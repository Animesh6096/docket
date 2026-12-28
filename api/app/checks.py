"""Validation rules. Each is a plain function of one invoice; duplicates are the one rule that needs the database."""

import re
import uuid
from collections.abc import Iterator
from datetime import date, timedelta
from decimal import Decimal

from rapidfuzz import fuzz
from sqlalchemy import text
from sqlalchemy.orm import aliased
from sqlmodel import Session, col, delete, select

from app.models import Document, Invoice, Issue, Status, now
from app.schema import AMOUNTS

REQUIRED = ("invoice_number", "invoice_date", "supplier_name", "total", "currency")
EXPECTED = ("customer_name", "subtotal", "tax", "line_items")
BLURRED = 0.8
CENT = Decimal("0.01")

Finding = tuple[str, str, str | None, str]  # code, severity, field, message
ONE_AT_A_TIME = text("SELECT pg_advisory_xact_lock(hashtext('duplicates'))")


def label(field: str) -> str:
    return field.replace("_", " ").capitalize()


def same_name(a: str | None, b: str | None) -> bool:
    return bool(a and b) and fuzz.token_set_ratio(a.casefold(), b.casefold()) >= 88


def check(invoice: Invoice, confidence: dict[int, float | None]) -> Iterator[Finding]:
    """`confidence` maps page number to OCR confidence, so values from a blurred scan get a second look."""
    evidence = {k: v for k, v in invoice.evidence.items() if k != "line_items"}
    for field in (*REQUIRED, *EXPECTED):
        if getattr(invoice, field) in (None, []) and field not in evidence:
            verb = "were" if field == "line_items" else "was"
            yield "missing", "error" if field in REQUIRED else "warning", field, f"{label(field)} {verb} not found."
    for field, proof in evidence.items():
        if proof.get("corrected"):
            continue
        if field == "currency" and invoice.currency is None:
            yield "unclear_currency", "error", field, f"“{proof['text']}” does not say which currency it is."
        elif getattr(invoice, field) is None:
            yield "unreadable_value", "error", field, f"“{proof['text']}” could not be read as a valid value."
        elif proof["box"] is None:
            yield "not_on_page", "error", field, f"“{proof['text']}” was not found on page {proof['page']}."
        elif (score := confidence.get(proof["page"])) is not None and score < BLURRED:
            yield (
                "poor_scan",
                "error",
                field,
                f"Page {proof['page']} is hard to read. Compare this value with the page.",
            )
        if proof.get("ambiguous") and invoice.invoice_date:
            yield (
                "ambiguous_date",
                "warning",
                field,
                f"Day or month first? “{proof['text']}” was read as {invoice.invoice_date:%-d %B %Y}.",
            )
    for field in AMOUNTS:
        if (value := getattr(invoice, field)) is not None and value < 0 and field != "discount":
            yield "negative", "error", field, f"{label(field)} is negative."
    if invoice.total == 0:
        yield "zero_total", "error", "total", "Total is zero."
    if invoice.invoice_date and invoice.invoice_date > date.today() + timedelta(days=1):
        yield "future_date", "error", "invoice_date", "Invoice date is in the future."
    if invoice.currency and not re.fullmatch(r"[A-Z]{3}", invoice.currency):
        yield "bad_currency", "error", "currency", "Currency must be a three-letter code such as USD."
    yield from _arithmetic(invoice)


def _arithmetic(invoice: Invoice) -> Iterator[Finding]:
    zero = Decimal(0)
    amounts = []
    for number, line in enumerate(invoice.line_items, 1):
        quantity, price, amount = (
            None if line.get(k) is None else Decimal(line[k]) for k in ("quantity", "unit_price", "amount")
        )
        amounts.append(amount)
        # A unit price printed to the cent can be off by half a cent per unit.
        if None not in (quantity, price, amount) and abs(quantity * price - amount) > abs(quantity) * CENT / 2 + CENT:
            message = f"Line {number}: {quantity} × {price} is {quantity * price:.2f}, not {amount}."
            yield "line_math", "error", "line_items", message
    subtotal, tax, total = invoice.subtotal, invoice.tax, invoice.total
    if amounts and None not in amounts:
        summed, slack = sum(amounts, zero), CENT * (len(amounts) + 1)
        targets = [t for t in (subtotal, total) if t is not None]  # tax-inclusive lines add up to the total instead
        if targets and all(abs(summed - t) > slack for t in targets):
            name = "subtotal" if subtotal is not None else "total"
            yield "lines_sum", "error", name, f"Line items add up to {summed:.2f}, not {targets[0]:.2f}."
    if subtotal is not None and total is not None and (tax is not None or subtotal > total):
        gross = subtotal + (tax or zero) + (invoice.shipping or zero)
        options = {gross, gross - abs(invoice.discount or zero)}  # some subtotals are printed after the discount
        if all(abs(option - total) > 2 * CENT for option in options):
            yield (
                "total_mismatch",
                "error",
                "total",
                f"Subtotal, tax and charges come to {min(options):.2f}, not {total:.2f}.",
            )


def recheck(
    session: Session, invoices: list[Invoice], confidence: dict[int, float | None], edited: bool = False
) -> None:
    """Replace the issues of these invoices. Holds a lock so two workers cannot both miss the same duplicate."""
    session.exec(ONE_AT_A_TIME)
    session.flush()
    ids = [invoice.id for invoice in invoices]
    session.exec(delete(Issue).where(col(Issue.invoice_id).in_(ids)))
    twins = _duplicates(session, ids, edited)
    for invoice in invoices:
        findings = [*check(invoice, confidence), *twins.get(invoice.id, [])]
        invoice.needs_review = invoice.reviewed_at is None and any(f[1] == "error" for f in findings)
        for code, severity, field, message in findings:
            session.add(
                Issue(
                    document_id=invoice.document_id,
                    invoice_id=invoice.id,
                    code=code,
                    severity=severity,
                    field=field,
                    message=message,
                )
            )


def _duplicates(session: Session, ids: list[int | None], edited: bool) -> dict[int | None, list[Finding]]:
    """New invoices are compared with older ones, so only the second copy is flagged. An edit is compared with all.
    An invoice listed in a spreadsheet is no copy of the PDF: that is what cross-checking is for."""
    rows = session.exec(
        text("""
        SELECT a.id, a.supplier_name AS ours, b.supplier_name AS theirs, b.invoice_number, d.name, b.first_page
        FROM invoices a
        JOIN invoices b ON b.number_key = a.number_key AND b.id <> a.id AND (:edited OR b.id < a.id)
        JOIN documents d ON d.id = b.document_id
        JOIN documents mine ON mine.id = a.document_id
        WHERE (mine.kind IN ('sheet', 'csv')) = (d.kind IN ('sheet', 'csv')) AND a.id = ANY(:ids) AND a.number_key <> ''
        ORDER BY b.id
        """),
        params={"ids": ids, "edited": edited},
    )
    found: dict[int | None, list[Finding]] = {}
    for row in rows:
        if row.id not in found and (same_name(row.ours, row.theirs) or not (row.ours and row.theirs)):
            where = f"Same supplier and number as page {row.first_page} of {row.name}."
            found[row.id] = [("duplicate", "error", "invoice_number", where)]
    return found


def remove(session: Session, document_id: uuid.UUID) -> bool:
    """Delete a document with all that belongs to it, unless it is being processed. Its copies elsewhere are checked
    again: they may be the only ones now, and their note names the deleted file."""
    session.exec(ONE_AT_A_TIME)
    mine = aliased(Invoice)
    numbers = select(mine.number_key).where(mine.document_id == document_id)
    flagged = select(Issue.invoice_id).where(Issue.code == "duplicate")
    others = select(Invoice).where(Invoice.document_id != document_id)
    copies = session.exec(others.where(col(Invoice.number_key).in_(numbers), col(Invoice.id).in_(flagged))).all()
    settled = col(Document.status).in_((Status.done, Status.failed))
    if not session.exec(delete(Document).where(col(Document.id) == document_id, settled)).rowcount:
        return False
    for copy in copies:
        edited = any(copy.evidence.get(field, {}).get("corrected") for field in ("invoice_number", "supplier_name"))
        recheck(session, [copy], confidences(session, copy.document_id, copy.first_page, copy.last_page), edited)
    return True


def approve(invoice: Invoice) -> None:
    invoice.reviewed_at, invoice.needs_review = now(), False


def confidences(session: Session, document_id: uuid.UUID, first: int, last: int) -> dict[int, float | None]:
    from app.models import Page

    query = select(Page.number, Page.confidence).where(
        Page.document_id == document_id, col(Page.number).between(first, last)
    )
    return dict(session.exec(query).all())
