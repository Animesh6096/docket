"""Rule-based extractor. Runs when no API key is set, and is the baseline the evaluation compares the model to."""

import re
from itertools import groupby

from app.readers import PageData, Span
from app.schema import AMOUNTS, Draft, Line, Printed, Start, merge
from app.values import LETTER, SYMBOLS, parse_amount, parse_date

LABELS = {
    "invoice_number": r"(?:tax )?(?:invoice|inv|bill|receipt|challan|memo)\s*(?:number|num|no|id|#)[\s.:#]*"
    r"|(?:চালানপত্র|চালান|বিল|মেমো) (?:নম্বর|নং)[\s.:]*",
    "invoice_date": r"(?:invoice date|date of issue|issue date|issued(?: on)?|date)\b[\s:]*"
    r"|(?:চালানের |বিলের )?তারিখ[\s:]*",
    "supplier_name": r"(?:seller|supplier|vendor|from|sold by|bill(?:ed|ing) by)\b\s*:?\s*"
    r"|(?:সরবরাহকারী|বিক্রেতা)(?:র নাম)?\s*:\s*",
    "customer_name": r"(?:client|customer|buyer|bill(?:ed|ing)? to|sold to|invoice to|ship(?:ped|ping)? to)\b\s*:?\s*"
    r"|(?:ক্রেতা|গ্রাহকে?)(?:র নাম)?\s*:\s*",
    "subtotal": r"(?:sub\s*-?total|net total|net amount|total net|taxable (?:amount|total))\b[\s:]*"
    r"|(?:উপমোট|মোট মূল্য|মোট মুল্য)[\s:]*",
    "discount": r"discount\b[\s:]*",
    "shipping": r"(?:shipping|freight|delivery)\b[\s:]*",
    "tax": r"(?:(?:sales )?tax|vat|gst|total vat)\b(?!\s*(?:id|no|reg|invoice))[\s:]*|(?:ম[ুূ]সক|ভ্যাট)(?!-)[\s:]*",
    "total": r"(?:(?:grand |invoice )?total(?: due| amount)?|amount due|balance due)\b"
    r"(?!\s*(?:net|vat|tax|quantity|qty|items))[\s:]*"
    r"|সর্বমোট[\s:]*",
}
ROW_END = re.compile(
    r"(?:sub\s*-?total|summary|total|tax|vat|discount|shipping|notes?|thank|(?:উপ|সর্ব)?মোট|ম[ুূ]সক|ভ্যাট)\b", re.I
)
CODE = re.compile(r"\b(USD|EUR|GBP|INR|CAD|AUD|JPY|CHF|PLN|SGD|AED|IDR|BDT)\b")


TITLE = re.compile(
    r"(?:(?:tax|vat|sales|cash|purchase|commercial|invoice|bill|receipt|memo|challan|proof|copy|original|of"
    r"|ক্যাশ|মেমো|চালানপত্র|চালান|কর|মূসক|বিল|রসিদ)(?:\s+|$))+",
    re.I,
)
TIME = re.compile(r"\s+\d{1,2}:\d{2}(?::\d{2})?(?: ?[ap]\.?m\.?)?$", re.I)
QUANTITY = re.compile(r"\b(qty|quantity)\b|পরিমাণ", re.I)
MONEY_SIGN = re.compile("|".join([CODE.pattern, *map(re.escape, SYMBOLS)]))


def _rows(page: PageData) -> list[list[Span]]:
    if page.source == "sheet":
        return [list(row) for _, row in groupby(page.spans, key=lambda s: s[2])]
    spans = iter(page.spans)
    return [[next(spans) for _ in line.split("   ")] for line in page.text.split("\n") if line]


def _after(rows: list[list[Span]], label: str, accept) -> str | None:
    """The value printed after a label: in the same span, else to its right, else just below any such label."""
    below = []
    for y, row in enumerate(rows):
        for x, span in enumerate(row):
            if not (match := re.match(label, span[0], re.I)):
                continue
            for text in (span[0][match.end() :], *(s[0] for s in row[x + 1 :])):
                if (text := text.strip(" :")) and accept(text):
                    return text
            if any(QUANTITY.search(s[0]) for s in row):  # a heading of the goods table, what is below it is no total
                continue
            under = (s[0] for next_row in rows[y + 1 : y + 3] for s in next_row if s[1] < span[3] and s[3] > span[1])
            below += [text for text in [next(under, "")] if accept(text)]
    return below[0] if below else None


def _lines(page: PageData, rows: list[list[Span]]) -> list[Line]:
    header = next((y for y, row in enumerate(rows) if any(QUANTITY.search(s[0]) for s in row)), None)
    items: list[Line] = []
    for row in rows[header + 1 :] if header is not None else []:
        if ROW_END.match(row[0][0]):
            break
        words = [
            s[0] for s in row if parse_amount(s[0]) is None or re.search(rf"{LETTER}{{2}}", MONEY_SIGN.sub("", s[0]))
        ]
        numbers = [s[0] for s in row if s[0] not in words and not re.fullmatch(r"\d+\.", s[0])]
        if words and len(numbers) >= 3:
            name = next((word for word in words if len(word) > 1), words[0])
            quantity, price, amount = numbers[-3:]
            items.append(Line(page=page.number, description=name, quantity=quantity, unit_price=price, amount=amount))
    return items


def _lone_date(rows: list[list[Span]]) -> str | None:
    """A date on a line of its own needs no label. Any other word on the line, such as "due", rules it out."""
    lines = (TIME.sub("", row[0][0]) for row in rows if len(row) == 1)
    return next((t for t in lines if parse_date(t) and not (re.search(r"\d[./-]\d", t) and re.search(LETTER, t))), None)


def _is_name(text: str) -> bool:
    return len(text) > 2 and not re.search(r"\d", text) and not any(re.match(v, text, re.I) for v in LABELS.values())


def _read(page: PageData) -> Draft:
    rows = _rows(page)
    accept = dict.fromkeys(AMOUNTS, lambda t: parse_amount(t) is not None and not parse_date(t)) | {
        "invoice_number": lambda t: re.fullmatch(r"[A-Za-z]*[\-/ ]?\d[\w\-/]*", t),
        "invoice_date": parse_date,
        "total": lambda t: parse_amount(t) and not parse_date(t),  # "Total due 0" says it is paid, not what it came to
    }
    found = {name: _after(rows, label, accept.get(name, _is_name)) for name, label in LABELS.items()}
    if rows and not found["supplier_name"]:
        found["supplier_name"] = next((r[0][0] for r in rows if not TITLE.fullmatch(r[0][0])), None)
    found["invoice_date"] = found["invoice_date"] or _lone_date(rows)
    found["total"] = found["total"] or _after(rows, r"net total\b[\s:]*", accept["total"])
    symbol = next((s for s in (*SYMBOLS, "$", "¥") if s in (found["total"] or "")), None)
    code = CODE.search(page.text)
    found["currency"] = code[1] if code else symbol
    values = {name: Printed(text=text, page=page.number) if text else None for name, text in found.items()}
    return Draft(**values, currency_code=code[1] if code else SYMBOLS.get(symbol or ""), line_items=_lines(page, rows))


def split(pages: list[PageData]) -> list[Start]:
    starts: list[Start] = []
    number = None
    for page in pages:
        found = _after(_rows(page), LABELS["invoice_number"], lambda t: re.fullmatch(r"[A-Za-z]*[\-/ ]?\d[\w\-/]*", t))
        if not starts or (found and found != number):
            starts.append(Start(page=page.number, is_invoice=bool(found) or len(pages) == 1))
        number = found or number
    return starts


def extract(pages: list[PageData]) -> list[Draft]:
    """One invoice across the given pages: details from the first page that has them, totals from the last."""
    drafts = [_read(page) for page in pages if page.text]
    if not drafts:
        return []
    merged = drafts[0]
    for draft in drafts[1:]:
        merged = merge(merged, draft)
    return [merged] if merged.invoice_number or merged.total else []
