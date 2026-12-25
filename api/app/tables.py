"""Read invoice registers straight from sheet columns. Exact, instant and free, so no model is asked."""

import re
from itertools import groupby

from rapidfuzz import fuzz

from app.readers import PageData
from app.schema import AMOUNTS, FIELDS, Draft, Line, Printed
from app.values import SYMBOLS, Box, parse_amount

HEADERS = {
    "invoice_number": "invoice number|invoice no|invoice|invoice id|inv no|inv number|bill no|bill number|document no",
    "invoice_date": "invoice date|date|issue date|bill date|document date",
    "supplier_name": "supplier|supplier name|vendor|vendor name|seller|seller name",
    "customer_name": "customer|customer name|client|client name|buyer|bill to",
    "subtotal": "subtotal|sub total|net total|net amount|taxable amount|total net|amount before tax",
    "discount": "discount|discount amount",
    "shipping": "shipping|freight|delivery|shipping cost",
    "tax": "tax|tax amount|vat|vat amount|gst|sales tax|total tax|total vat",
    "total": "total|total amount|invoice total|grand total|amount due|gross amount|total gross|total due",
    "currency": "currency|currency code|ccy",
    "description": "description|item|item description|product|service",
    "quantity": "quantity|qty",
    "unit_price": "unit price|price|rate|unit cost|net price",
    "amount": "line total|line amount|amount|item total|net worth",
}
LINE_COLUMNS = ("description", "quantity", "unit_price", "amount")


class Cell(Printed):
    box: Box


class Row(Line):
    box: Box


def map_columns(cells: dict[int, Cell]) -> dict[str, int]:
    """Match header cells to fields, best match first. Each column and each field is used once."""
    scores = []
    for column, cell in cells.items():
        header = " ".join(re.findall(r"[a-z]+", cell.text.lower().replace("#", " no ")))
        for field, names in HEADERS.items():
            if header and (score := max(fuzz.ratio(header, name) for name in names.split("|"))) >= 88:
                scores.append((score, field, column))
    mapping: dict[str, int] = {}
    for _, field, column in sorted(scores, reverse=True):
        if field not in mapping and column not in mapping.values():
            mapping[field] = column
    return mapping


def read_table(pages: list[PageData]) -> list[Draft]:
    """Invoices in a sheet with one row per invoice or per line item. Empty when the sheet is not such a table."""
    rows: list[dict[int, Cell]] = []
    for page in pages:
        for _, spans in groupby(page.spans, key=lambda s: s[2]):
            rows.append({int(x0): Cell(text=t, page=page.number, box=(x0, y0, x1, y1)) for t, x0, y0, x1, y1 in spans})
    for at, row in enumerate(rows[:20]):
        columns = map_columns(row)
        if "invoice_number" in columns and columns.keys() & {"total", "amount"} and len(columns) >= 3:
            return _read_rows(rows[at + 1 :], columns)
    return []


def _read_rows(rows: list[dict[int, Cell]], columns: dict[str, int]) -> list[Draft]:
    records = [{field: row[column] for field, column in columns.items() if column in row} for row in rows]
    has_lines = "amount" in columns or "description" in columns
    groups: list[list[dict[str, Cell]]] = []
    for record in records:
        number = record.get("invoice_number")
        if number and re.match(r"(grand |sub ?)?totals?\b", number.text, re.I):
            continue
        same = groups and (not number or number.text == groups[-1][0]["invoice_number"].text)
        if has_lines and same:
            groups[-1].append(record)
        elif number:
            groups.append([record])
    return [_draft(group, has_lines) for group in groups]


def _draft(group: list[dict[str, Cell]], has_lines: bool) -> Draft:
    values = {field: next((r[field] for r in group if field in r), None) for field in FIELDS}
    code = values["currency"] and values["currency"].text.strip()
    if not code:  # the symbol may sit in the amounts instead
        for cell in (values[name] for name in AMOUNTS if values[name]):
            if symbol := next((s for s in SYMBOLS if s in cell.text), None):
                values["currency"], code = cell.model_copy(update={"text": symbol}), symbol
                break
    lines = []
    for record in group if has_lines else []:
        cells = {name: record[name] for name in LINE_COLUMNS if name in record}
        if "description" in cells or parse_amount(cells["amount"].text if "amount" in cells else None) is not None:
            boxes = [c.box for c in cells.values()]
            box = (min(b[0] for b in boxes), boxes[0][1], max(b[2] for b in boxes), boxes[0][3])
            texts = {name: cells[name].text if name in cells else None for name in LINE_COLUMNS}
            lines.append(Row(page=next(iter(cells.values())).page, box=box, **texts))
    return Draft(**values, currency_code=SYMBOLS.get(code or "", code), line_items=lines)
