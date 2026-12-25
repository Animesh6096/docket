"""Cross verification: match the invoices of two documents, whatever their file types, and list what differs."""

import re
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel

from app.checks import same_name
from app.models import Invoice

COMPARED = ("invoice_number", "invoice_date", "supplier_name", "customer_name", "subtotal", "tax", "total", "currency")
CENT = Decimal("0.01")


class Difference(BaseModel):
    field: str
    left: str | None
    right: str | None


class Side(BaseModel):
    id: int
    page: int
    invoice_number: str | None
    supplier_name: str | None
    total: Decimal | None
    currency: str | None


class Pair(BaseModel):
    result: Literal["match", "differs", "left_only", "right_only"]
    left: Side | None
    right: Side | None
    differences: list[Difference] = []


def compare(left: list[Invoice], right: list[Invoice]) -> list[Pair]:
    """Match on invoice number first, then on supplier, date and total for numbers that were misread or are missing."""
    waiting = {invoice.id: invoice for invoice in right}
    by_number: dict[str, list[Invoice]] = {}
    for invoice in right:
        by_number.setdefault(_key(invoice), []).append(invoice)
    matched: dict[int | None, Invoice] = {}
    same_number = lambda i: by_number.get(_key(i), []) if _key(i) else []  # noqa: E731
    same_details = lambda i: [o for o in waiting.values() if _alike(i, o)]  # noqa: E731
    for candidates in (same_number, same_details):
        for invoice in left:
            if invoice.id in matched:
                continue
            if options := [o for o in candidates(invoice) if o.id in waiting]:
                best = min(
                    options,
                    key=lambda o: (not same_name(invoice.supplier_name, o.supplier_name), o.total != invoice.total),
                )
                matched[invoice.id] = waiting.pop(best.id)
    pairs = []
    for invoice in left:
        other = matched.get(invoice.id)
        differences = _differences(invoice, other) if other else []
        result = "left_only" if not other else "differs" if differences else "match"
        pairs.append(Pair(result=result, left=_side(invoice), right=_side(other), differences=differences))
    pairs += [Pair(result="right_only", left=None, right=_side(o)) for o in waiting.values()]
    return sorted(pairs, key=lambda p: p.result == "match")


def _key(invoice: Invoice) -> str:
    return re.sub(r"[\W_]", "", invoice.invoice_number or "").upper()


def _alike(a: Invoice, b: Invoice) -> bool:
    return (
        a.total is not None
        and a.total == b.total
        and a.invoice_date == b.invoice_date
        and same_name(a.supplier_name, b.supplier_name)
    )


def _same(field: str, a: Any, b: Any) -> bool:
    if isinstance(a, Decimal):
        return abs(a - b) <= CENT
    if field.endswith("_name"):
        return same_name(a, b)
    if field == "invoice_number":
        return re.sub(r"[\W_]", "", a).upper() == re.sub(r"[\W_]", "", b).upper()
    return a == b


def _differences(a: Invoice, b: Invoice) -> list[Difference]:
    """A field that one side does not have cannot disagree, so it is not reported."""
    found = []
    for field in COMPARED:
        x, y = getattr(a, field), getattr(b, field)
        if x is not None and y is not None and not _same(field, x, y):
            found.append(Difference(field=field, left=str(x), right=str(y)))
    if a.line_items and b.line_items:
        ours, theirs = ([Decimal(i["amount"]) for i in inv.line_items if i.get("amount")] for inv in (a, b))
        if len(a.line_items) != len(b.line_items):
            found.append(
                Difference(field="line_items", left=f"{len(a.line_items)} lines", right=f"{len(b.line_items)} lines")
            )
        elif sorted(ours) != sorted(theirs):
            only = lambda x, y: ", ".join(map(str, sorted(set(x) - set(y)))) or None  # noqa: E731
            found.append(Difference(field="line_items", left=only(ours, theirs), right=only(theirs, ours)))
    return found


def _side(invoice: Invoice | None) -> Side | None:
    return invoice and Side(page=invoice.first_page, **invoice.model_dump(include=set(Side.model_fields)))
