"""Invoices as a file: Excel for people, CSV for the next system."""

import csv
import io
from collections.abc import Iterable
from decimal import Decimal
from typing import Any, Literal

from openpyxl import Workbook
from openpyxl.cell import WriteOnlyCell
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE

from app.checks import label
from app.models import Invoice
from app.schema import FIELDS

Format = Literal["xlsx", "csv"]
TYPES = {"xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "csv": "text/csv; charset=utf-8"}
HEAD = ["Document", "Page", *map(label, FIELDS), "Status", "Problems"]
LINE_HEAD = ["Document", "Page", "Invoice number", "Supplier name", "Description", "Quantity", "Unit price", "Amount"]
RUNS = ("=", "+", "-", "@", "\t", "\r")  # strangers write these texts, and a spreadsheet runs one that starts so
Row = tuple[Invoice, str, str | None]  # the invoice, the name of its document, its problems


def _cells(invoice: Invoice, document: str, problems: str | None) -> list[Any]:
    status = "Needs review" if invoice.needs_review else "Approved" if invoice.reviewed_at else "Checks passed"
    return [document, invoice.first_page, *(getattr(invoice, name) for name in FIELDS), status, problems]


def to_csv(rows: Iterable[Row]) -> bytes:
    """One row per invoice. The mark at the start tells Excel that the file is UTF-8, or it garbles Bangla."""
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(HEAD)
    for row in rows:
        writer.writerow(f"'{v}" if isinstance(v, str) and v.startswith(RUNS) else v for v in _cells(*row))
    return buffer.getvalue().encode("utf-8-sig")


def to_xlsx(rows: Iterable[Row]) -> bytes:
    """Invoices on one sheet and their lines on another.
    shortcut: a sheet holds 1,048,576 rows, split the export by date when more lines than that are asked for."""
    book = Workbook(write_only=True)
    invoices, lines = book.create_sheet("Invoices"), book.create_sheet("Line items")

    def add(sheet: Any, values: Iterable[Any]) -> None:
        cells = []
        for value in values:
            if isinstance(value, str):
                cell = WriteOnlyCell(sheet, ILLEGAL_CHARACTERS_RE.sub("", value))
                cell.data_type = "s"  # text stays text, even when it looks like a formula
                value = cell
            cells.append(value)
        sheet.append(cells)

    for sheet, head in ((invoices, HEAD), (lines, LINE_HEAD)):
        sheet.freeze_panes = "A2"
        for at in range(len(head)):
            sheet.column_dimensions[chr(ord("A") + at)].width = 18
        add(sheet, head)
    for invoice, document, problems in rows:
        add(invoices, _cells(invoice, document, problems))
        places = invoice.evidence.get("line_items") or []
        for at, line in enumerate(invoice.line_items):
            page = places[at]["page"] if at < len(places) else invoice.first_page
            numbers = (None if line.get(k) is None else Decimal(line[k]) for k in ("quantity", "unit_price", "amount"))
            add(lines, [document, page, invoice.invoice_number, invoice.supplier_name, line["description"], *numbers])
    buffer = io.BytesIO()
    book.save(buffer)
    return buffer.getvalue()
