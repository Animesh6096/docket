"""Turn printed text into numbers and dates, and prove where on the page it was printed."""

import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

from rapidfuzz import fuzz

from app.readers import PageData, Span

Box = tuple[float, float, float, float]
SYMBOLS = {"€": "EUR", "£": "GBP", "₹": "INR", "₩": "KRW", "zł": "PLN", "Rp": "IDR", "R$": "BRL", "₺": "TRY"}
SYMBOLS |= {"৳": "BDT", "Tk": "BDT", "টাকা": "BDT"}
DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
BANGLA_MONTHS = {
    "জানু": "Jan", "ফেব্রু": "Feb", "মার্চ": "Mar", "এপ্রিল": "Apr", "মে": "May", "জুন": "Jun", "জুলাই": "Jul",
    "আগ": "Aug", "সেপ্ট": "Sep", "অক্টো": "Oct", "নভে": "Nov", "ডিসে": "Dec",
}  # fmt: skip
LETTER = r"(?:[^\W\d_]|[ঁ-ৣ])"  # Python does not count Bangla vowel signs as letters
NAMED_DATES = ("%d %b %Y", "%d %B %Y", "%b %d %Y", "%B %d %Y", "%d %b %y", "%b %d %y")
NUMERIC_DATE = re.compile(r"(?<!\d)(\d{1,2})[./\- ](\d{1,2})[./\- ](\d{4}|\d{2})(?!\d)")

STATES = (  # without DE, which German postcodes also start with
    "A[AEKLPRZ]|C[AOT]|DC|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|P[AR]|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY]"
)
US_ADDRESS = re.compile(rf"\b(?:{STATES}),? \d{{5}}(?:-\d{{4}})?\b|\bUSA\b")


def parse_amount(text: str | None) -> Decimal | None:
    """Read 1,234.50, 1.234,50, (12.00) and ১,২৩,৪৫০/- alike. Percentages and anything unclear are None, no guess."""
    if not text or "%" in text:
        return None
    digits = re.sub(r"[^\d.,()\-]", "", re.sub(rf"{LETTER}+\.|/[-=]", "", text))  # Rs. and the /- after whole taka
    negative = digits.startswith(("-", "(")) or digits.endswith("-")
    digits = digits.strip("()-").rstrip(".,")
    mark = max(digits.rfind("."), digits.rfind(","))
    if mark >= 0:
        sign, head, tail = digits[mark], digits[:mark], digits[mark + 1 :]
        other = "," if sign == "." else "."
        grouped = len(tail) == 3 and other not in head and 1 <= len(head) <= 3 and head.strip("0")
        if digits.count(sign) > 1 or grouped:
            head, tail = digits.replace(sign, ""), ""
        digits = f"{re.sub('[.,]', '', head)}.{tail}" if tail else re.sub("[.,]", "", head)
    try:
        value = Decimal(digits)
    except InvalidOperation:
        return None
    return -value if negative else value


def month_first(text: str) -> bool | None:
    """Whether a document writes 12/31 or 31/12, judged from every date in it. None when nothing settles it."""
    pairs = [(int(a), int(b)) for a, b, _ in NUMERIC_DATE.findall(text)]
    american, european = any(b > 12 >= a for a, b in pairs), any(a > 12 >= b for a, b in pairs)
    return american if american != european else None


def parse_date(text: str | None, us_order: bool | None = None) -> date | None:
    clean = re.sub(r"[ঀ-৿]+", _month, (text or "").translate(DIGITS).replace(",", " "))
    clean = re.sub(r"(\d)(st|nd|rd|th)\b", r"\1", clean, flags=re.I)
    clean = " ".join(re.sub(r"\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b", "", clean, flags=re.I).split())
    if iso := re.search(r"(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)", clean):
        year, month, day = map(int, iso.groups())
    elif numeric := NUMERIC_DATE.search(clean):
        first, second, year = map(int, numeric.groups())
        us = second > 12 or (first <= 12 and bool(us_order))
        month, day = (first, second) if us else (second, first)
        year += 2000 if year < 100 else 0
    else:
        for pattern in NAMED_DATES:
            try:
                return datetime.strptime(re.sub(r"[-/.]", " ", clean).replace("  ", " "), pattern).date()
            except ValueError:
                continue
        return None
    if year < 1900:  # a year of the Bangla calendar, such as 1432
        return None
    try:
        return date(year, month, day)
    except ValueError:
        return None


def _month(word: re.Match) -> str:
    return next((f" {month} " for start, month in BANGLA_MONTHS.items() if word[0].startswith(start)), " ")


def ambiguous_date(text: str, us_order: bool | None) -> bool:
    found = NUMERIC_DATE.search(text)
    return bool(us_order is None and found and int(found[1]) <= 12 and int(found[2]) <= 12 and found[1] != found[2])


def locate(text: str, page: PageData, last: bool = False) -> Box | None:
    """Box of `text` on the page, or None if it is not printed there. Digits must match exactly; names may differ by
    an OCR slip. `last` picks the final occurrence, which is where totals are."""
    tokens = re.findall(rf"{LETTER}+|\d+", text)
    if not text.strip():
        return None
    if tokens:
        before = r"(?<!\d)(?<!\d[.,])" if tokens[0].isdigit() else r"(?<![^\W\d_])"
        after = r"(?!\d)(?![.,]\d)" if tokens[-1].isdigit() else r"(?![^\W\d_])"
        pattern = before + r"[\W_]*".join(map(re.escape, tokens)) + after
    else:
        pattern = re.escape(text.strip())  # a lone symbol such as €
    offsets, joined = [], ""
    for span in page.spans:
        offsets.append(len(joined))
        joined += span[0] + " "
    if matches := list(re.finditer(pattern, joined, re.I)):
        match = matches[-1 if last else 0]
        parts = [
            _slice(span, match.start() - at, match.end() - at, page.source == "sheet")
            for span, at in zip(page.spans, offsets, strict=True)
            if at < match.end() and match.start() < at + len(span[0])
        ]
        return min(p[0] for p in parts), min(p[1] for p in parts), max(p[2] for p in parts), max(p[3] for p in parts)
    if any(t.isdigit() for t in tokens) or len(text) < 5:
        return None
    close = max(page.spans, key=lambda s: fuzz.partial_ratio(text.casefold(), s[0].casefold()), default=None)
    if close and len(close[0]) >= 0.8 * len(text) and fuzz.partial_ratio(text.casefold(), close[0].casefold()) >= 88:
        return close[1:]
    return None


def _slice(span: Span, start: int, end: int, whole: bool) -> Box:
    text, x0, y0, x1, y1 = span
    if whole:
        return x0, y0, x1, y1
    step = (x1 - x0) / len(text)
    return x0 + max(0, start) * step, y0, x0 + min(len(text), end) * step, y1
