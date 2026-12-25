"""Read invoice registers straight from sheet columns. Exact, instant and free, so no model is asked."""

import re
from itertools import groupby
from unicodedata import normalize

from rapidfuzz import fuzz

from app.readers import PageData
from app.schema import AMOUNTS, FIELDS, Draft, Line, Printed
from app.values import SYMBOLS, Box, parse_amount

HEADERS = {
    "invoice_number": "invoice number|invoice no|invoice|invoice id|inv no|inv number|bill no|bill number|document no"
    "|challan no|challan number|memo no|চালান নম্বর|চালান নং|চালানপত্র নম্বর|বিল নম্বর|বিল নং|মেমো নং",
    "invoice_date": "invoice date|date|issue date|bill date|document date|challan date|তারিখ|চালানের তারিখ|বিলের তারিখ",
    "supplier_name": "supplier|supplier name|vendor|vendor name|seller|seller name"
    "|সরবরাহকারী|সরবরাহকারীর নাম|বিক্রেতা|বিক্রেতার নাম",
    "customer_name": "customer|customer name|client|client name|buyer|bill to|ক্রেতা|ক্রেতার নাম|গ্রাহক|গ্রাহকের নাম",
    "subtotal": "subtotal|sub total|net total|net amount|taxable amount|total net|amount before tax|উপমোট",
    "discount": "discount|discount amount|ছাড়",
    "shipping": "shipping|freight|delivery|shipping cost|পরিবহন খরচ|ডেলিভারি চার্জ",
    "tax": "tax|tax amount|vat|vat amount|gst|sales tax|total tax|total vat|ভ্যাট|মূসক|মূসকের পরিমাণ|ভ্যাটের পরিমাণ",
    "total": "total|total amount|invoice total|grand total|amount due|gross amount|total gross|total due"
    "|সর্বমোট|সর্বমোট মূল্য|সর্বমোট টাকা",
    "currency": "currency|currency code|ccy|মুদ্রা",
    "description": "description|item|item description|product|service|পণ্যের বিবরণ|পণ্যের নাম|বিবরণ|পণ্য",
    "quantity": "quantity|qty|পরিমাণ",
    "unit_price": "unit price|price|rate|unit cost|net price|একক মূল্য|দর",
    "amount": "line total|line amount|amount|item total|net worth|মোট মূল্য|মূল্য",
}
CODES = ("BDT", "USD", "EUR", "GBP", "INR")
UNITS = {"tk", "taka", "টাকা", normalize("NFC", "টাকায়"), *map(str.lower, CODES)}  # as in Total (BDT)
LINE_COLUMNS = ("description", "quantity", "unit_price", "amount")


class Cell(Printed):
    box: Box


class Row(Line):
    box: Box


def map_columns(cells: dict[int, Cell]) -> dict[str, int]:
    """Match header cells to fields, best match first. Each column and each field is used once."""
    scores = []
    for column, cell in cells.items():
        words = re.findall(r"[a-zঀ-৿]+", cell.text.lower().replace("#", " no "))
        header = " ".join(words[:1] + [word for word in words[1:] if word not in UNITS])
        for field, names in HEADERS.items():
            known = normalize("NFC", names).split("|")
            if header and (score := max(fuzz.ratio(header, name) for name in known)) >= 88:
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
            return _read_rows(rows[at + 1 :], columns, [row[columns[n]] for n in (*AMOUNTS, "amount") if n in columns])
    return []


def _read_rows(rows: list[dict[int, Cell]], columns: dict[str, int], heads: list[Cell]) -> list[Draft]:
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
    return [_draft(group, has_lines, heads) for group in groups]


def _draft(group: list[dict[str, Cell]], has_lines: bool, heads: list[Cell]) -> Draft:
    values = {field: next((r[field] for r in group if field in r), None) for field in FIELDS}
    code = values["currency"] and values["currency"].text.strip()
    if not code:  # the symbol may sit in the amounts or their headers instead
        for cell in (*(values[name] for name in AMOUNTS if values[name]), *heads):
            if symbol := next((s for s in (*SYMBOLS, *CODES) if s in cell.text), None):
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
