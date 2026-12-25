"""Pages in, invoices out. Finds where each invoice starts, reads it, and ties every value to its place on the page."""

import re
from collections.abc import Callable
from decimal import Decimal
from typing import Any
from unicodedata import normalize

from PIL import Image

from app import llm, offline
from app.config import settings
from app.readers import BANGLA, PageData
from app.schema import AMOUNTS, FIELDS, Draft, Drafts, Printed, Starts, merge
from app.tables import read_table
from app.values import DIGITS, SYMBOLS, US_ADDRESS, ambiguous_date, locate, month_first, parse_amount, parse_date

SPLIT_WINDOW = 100
PART = 8  # pages per request; longer invoices are read in parts and joined
Render = Callable[[int], Image.Image]


def split(pages: list[PageData]) -> list[tuple[int, int]]:
    """Page ranges that each hold one invoice. Covers, letters and blank pages are left out."""
    numbers = [page.number for page in pages]
    if len(pages) == 1:
        return [(numbers[0], numbers[0])]
    if not settings.llm_key:
        starts = offline.split(pages)
    else:
        starts = []
        for at in range(0, len(pages), SPLIT_WINDOW):
            window = pages[max(0, at - 1) : at + SPLIT_WINDOW]  # one page of overlap shows what came before
            answer, _ = llm.ask("split", [_block(page.number, _edges(page.text)) for page in window], Starts)
            starts += [s for s in answer.starts if numbers[at] <= s.page <= window[-1].number]
    kinds = {numbers[0]: True} | {s.page: s.is_invoice for s in starts}
    ordered = sorted(kinds)
    ends = [start - 1 for start in ordered[1:]] + [numbers[-1]]
    return [(start, end) for start, end in zip(ordered, ends, strict=True) if kinds[start]]


def extract(pages: list[PageData], render: Render) -> tuple[list[Draft], dict | None]:
    if pages[0].source == "sheet" and (drafts := read_table(pages)):
        return drafts, None
    if not settings.llm_key:
        return offline.extract(pages), None
    if len(pages) > PART:
        return _in_parts(pages, PART, render)
    content = []
    for page in pages:
        if page.source == "ocr":  # read from the picture, so the OCR text stays an independent check on every value
            content += [_block(page.number, "Scan, attached as an image."), render(page.number)]
        else:
            content.append(_block(page.number, page.text))
            if page.source == "text" and BANGLA.search(page.text):  # the text has exact digits, the picture exact words
                content.append(render(page.number))
    try:
        answer, usage = llm.ask("extract", content, Drafts)
        return answer.invoices, usage
    except llm.TooLong:
        if len(pages) == 1:
            raise
        return _in_parts(pages, len(pages) // 2, render)


def settle(draft: Draft, pages: list[PageData]) -> dict[str, Any]:
    """Invoice columns from a draft: numbers and dates parsed by code, and the place each value was printed."""
    whole = "\n".join(page.text for page in pages)
    american, order = bool(US_ADDRESS.search(whole)), month_first(whole)
    us_order = american if order is None else order  # going by the address is a guess, so it carries a warning
    dollars = {"$": "USD"} if american else {}
    values: dict[str, Any] = {}
    evidence: dict[str, Any] = {}
    for name in FIELDS:
        printed: Printed | None = getattr(draft, name)
        if printed is None or not (text := normalize("NFC", printed.text).strip()):
            continue
        page, box = _find(printed, pages, last=name in AMOUNTS)
        evidence[name] = {"text": text, "page": page.number, "box": box}
        if name in AMOUNTS:
            values[name] = _number(text, page)
        elif name == "invoice_date":
            values[name] = parse_date(text, us_order)
            evidence[name]["ambiguous"] = ambiguous_date(text, order)
        elif name == "currency":
            signs = SYMBOLS | dollars
            code = signs.get(text) or (draft.currency_code or "").strip().upper()
            values[name] = code if re.fullmatch(r"[A-Z]{3}", code) else None
            # A model can garble a lone sign. A sign of the same currency on the page confirms it.
            if not box and (sign := next((s for s in signs if signs[s] == code and locate(s, page)), None)):
                evidence[name] |= {"text": sign, "box": locate(sign, page)}
        else:
            values[name] = text.translate(DIGITS) if name == "invoice_number" else text
    lines, places = [], []
    for line in draft.line_items:
        page = next((p for p in pages if p.number == line.page), pages[0])
        parts = {n: getattr(line, n) for n in ("quantity", "unit_price", "amount")}
        number = {n: _number(text, page) if text else None for n, text in parts.items()}
        anchor = line.amount or line.description or ""
        lines.append({"description": line.description} | {n: None if v is None else str(v) for n, v in number.items()})
        places.append({"page": page.number, "box": getattr(line, "box", None) or locate(anchor, page)})
    return values | {"line_items": lines, "evidence": evidence | {"line_items": places}}


def _in_parts(pages: list[PageData], size: int, render: Render) -> tuple[list[Draft], dict | None]:
    drafts: list[Draft] = []
    total: dict | None = None
    for at in range(0, len(pages), size):
        found, usage = extract(pages[at : at + size], render)
        if drafts and found and _continues(drafts[-1], found[0]):
            drafts[-1] = merge(drafts[-1], found.pop(0))
        drafts += found
        if usage:
            total = usage | {k: usage[k] + (total or {}).get(k, 0) for k in ("input_tokens", "output_tokens")}
    return drafts, total


def _continues(before: Draft, after: Draft) -> bool:
    return not after.invoice_number or after.invoice_number.text == getattr(before.invoice_number, "text", None)


def _find(printed: Printed, pages: list[PageData], last: bool) -> tuple[PageData, Any]:
    ordered = sorted(pages, key=lambda p: p.number != printed.page)
    if box := getattr(printed, "box", None):
        return ordered[0], box
    return next(
        ((p, box) for p in ordered if (box := locate(normalize("NFC", printed.text), p, last))), (ordered[0], None)
    )


def _number(text: str, page: PageData) -> Decimal | None:
    plain = page.source == "sheet" and re.fullmatch(r"-?\d+(\.\d+)?", text)
    return Decimal(text) if plain else parse_amount(text)


def _edges(text: str) -> str:
    lines = text.split("\n")
    return text if len(lines) <= 18 else "\n".join([*lines[:14], "...", *lines[-4:]])


def _block(number: int, text: str) -> str:
    return f'<page number="{number}">\n{text.replace("</page", "< /page")}\n</page>'
