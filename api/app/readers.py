"""Every file becomes pages. Every page becomes text plus positioned spans. Nothing downstream sees file types."""

import csv
import io
import math
import re
import statistics
import zipfile
from collections.abc import Iterator
from ctypes import c_int
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from threading import Lock
from typing import Literal
from unicodedata import normalize

import numpy as np
import pypdfium2 as pdfium
from PIL import Image, ImageOps
from python_calamine import CalamineWorkbook
from tesserocr import PSM, PyTessBaseAPI

from app.config import settings

Kind = Literal["pdf", "image", "sheet", "csv"]
Box = tuple[float, float, float, float]
Line = tuple[np.ndarray, str, float]  # corners in pixels, text, score
Span = tuple[str, float, float, float, float]  # text, x0, y0, x1, y1: 0..1 of the page, or grid cells on a sheet

ROWS_PER_PAGE = 100
OCR_WIDTH = 1700  # about 200 dpi on A4
BANGLA = re.compile("[ঁ-ৣ]")
SHRINK = 0.7  # the Bangla engine reads smaller letters best
NUMBER = re.compile(r"[A-Za-z\d.,/\-]*\d[A-Za-z\d.,/\-]*")
MAX_UNZIPPED = 500 * 1024 * 1024
PDFIUM = Lock()  # PDFium is not thread-safe
Image.MAX_IMAGE_PIXELS = 100_000_000


class Unreadable(Exception):
    """The file itself is the problem. Retrying cannot help, and the message is shown to the user."""


@dataclass
class PageData:
    number: int
    source: Literal["text", "ocr", "sheet"]
    text: str
    spans: list[Span]
    confidence: float | None = None
    sheet: str | None = None


def sniff(head: bytes, name: str) -> Kind:
    """Decide the type from the content. The extension only has to agree."""
    suffix = Path(name).suffix.lower()
    signatures: list[tuple[bytes, Kind, set[str]]] = [
        (b"%PDF-", "pdf", {".pdf"}),
        (b"\xff\xd8\xff", "image", {".jpg", ".jpeg"}),
        (b"\x89PNG\r\n\x1a\n", "image", {".png"}),
        (b"II*\0", "image", {".tif", ".tiff"}),
        (b"MM\0*", "image", {".tif", ".tiff"}),
        (b"PK\x03\x04", "sheet", {".xlsx"}),
        (b"\xd0\xcf\x11\xe0", "sheet", {".xls", ".xlsx"}),
    ]
    if not head.strip():
        raise Unreadable("The file is empty.")
    for magic, kind, suffixes in signatures:
        if suffix in suffixes and magic in head[: 1024 if kind == "pdf" else len(magic)]:
            return kind
    if suffix == ".csv" and b"\0" not in head:
        return "csv"
    if suffix in {s for *_, suffixes in signatures for s in suffixes}:
        raise Unreadable(f"The content is not a valid {suffix[1:].upper()} file.")
    raise Unreadable("Unsupported type. Use PDF, JPG, PNG, TIFF, XLSX, XLS or CSV.")


def count_pages(path: Path, kind: Kind) -> int:
    if kind == "pdf":
        with PDFIUM, _open_pdf(path) as pdf:
            return len(pdf)
    if kind == "image":
        return getattr(_open_image(path), "n_frames", 1)
    return sum(max(1, math.ceil(len(rows) / ROWS_PER_PAGE)) for _, rows in _sheets(path, kind))


def read_pages(path: Path, kind: Kind, first: int, last: int) -> Iterator[PageData | tuple[int, str]]:
    """Yield pages first..last (from 1). A page that fails yields (number, reason) so the rest still get through."""
    if kind in ("sheet", "csv"):
        yield from (page for page in _sheet_pages(path, kind) if first <= page.number <= last)
        return
    for number in range(first, last + 1):
        try:
            yield (kind == "pdf" and _digital_page(path, number)) or _scanned_page(path, kind, number)
        except Exception as error:  # noqa: BLE001 - one broken page must not lose the other 999
            yield number, f"Page {number} could not be read ({type(error).__name__})."


def page_image(path: Path, kind: Kind, number: int, width: int) -> Image.Image:
    if kind == "pdf":
        with PDFIUM, _open_pdf(path) as pdf:
            page = pdf[number - 1]
            scale = min(width / page.get_width(), 10_000 / page.get_height())
            return page.render(scale=scale).to_pil().convert("RGB")
    image = _open_image(path)
    image.seek(number - 1)
    if image.mode.startswith("I"):  # 16-bit scans
        image = Image.fromarray((np.asarray(image) / 257).astype("uint8"))
    image = ImageOps.exif_transpose(image).convert("RGB")
    return image.resize((width, max(1, round(image.height * width / image.width))), Image.Resampling.LANCZOS)


def arrange(spans: list[Span], slope: float = 0) -> tuple[str, list[Span]]:
    """Put spans in reading order and lay them out as rows. `slope` levels the rows of a tilted scan."""

    def middle(s: Span) -> float:
        return (s[2] + s[4]) / 2 - slope * (s[1] + s[3]) / 2

    rows: list[list[Span]] = []
    for span in sorted(spans, key=middle):
        if rows and middle(span) - statistics.fmean(map(middle, rows[-1])) < 0.5 * (span[4] - span[2]):
            rows[-1].append(span)
        else:
            rows.append([span])
    rows = [sorted(row, key=lambda s: s[1]) for row in rows]
    return "\n".join("   ".join(s[0] for s in row) for row in rows), [s for row in rows for s in row]


def _clean(text: str) -> str:
    return " ".join(normalize("NFC", text).replace("\0", "").split())  # PostgreSQL cannot store NUL


def _open_pdf(path: Path) -> pdfium.PdfDocument:
    try:
        return pdfium.PdfDocument(path)
    except pdfium.PdfiumError as error:
        locked = "password" in str(error).lower()
        raise Unreadable("The PDF is password protected." if locked else "The PDF is damaged.") from error


def _open_image(path: Path) -> Image.Image:
    try:
        image = Image.open(path)
        image.load()
        return image
    except Exception as error:
        raise Unreadable("The image is damaged or too large.") from error


def _digital_page(path: Path, number: int) -> PageData | None:
    """Text layer of a PDF page, or None when there is no usable one and the page needs OCR."""
    with PDFIUM, _open_pdf(path) as pdf:
        page = pdf[number - 1]
        layer = page.get_textpage()

        def corner(x: float, y: float) -> tuple[float, float]:
            dx, dy = c_int(), c_int()  # PDFium applies rotation and crop box for us
            pdfium.raw.FPDF_PageToDevice(page, 0, 0, 10_000, 10_000, 0, x, y, dx, dy)
            return dx.value / 10_000, dy.value / 10_000

        spans = []
        rects = [layer.get_rect(i) for i in range(layer.count_rects())]
        for left, bottom, right, top in _join(rects, [layer.get_text_bounded(*r).endswith(" ") for r in rects]):
            if text := _clean(layer.get_text_bounded(left, bottom, right, top)):
                (ax, ay), (bx, by) = corner(left, bottom), corner(right, top)
                spans.append((text, min(ax, bx), min(ay, by), max(ax, bx), max(ay, by)))
    joined = "".join(s[0] for s in spans)
    if len(joined) < 20 or joined.count("\ufffd") > len(joined) * 0.05 or joined.count("‡") > len(joined) * 0.01:
        return None  # ‡ is the most common letter of Bijoy, old Bangla fonts that store Latin signs
    if len(BANGLA.findall(joined)) > len(joined) * 0.05:
        return _exact_digits(_scanned_page(path, "pdf", number), spans)
    text, spans = arrange(spans)
    return PageData(number, "text", text, spans)


def _exact_digits(seen: PageData, stored: list[Span]) -> PageData:
    """A PDF keeps the shapes of Bangla words, not their spelling, but its digits are exact. So: words from the picture,
    digits from the file."""
    spans = []
    for text, x0, y0, x1, y1 in seen.spans:
        inside = [s[0] for s in stored if x0 < (s[1] + s[3]) / 2 < x1 and y0 < (s[2] + s[4]) / 2 < y1]
        exact = NUMBER.findall(" ".join(inside))
        if len(exact) == len(NUMBER.findall(text)):
            text = NUMBER.sub(lambda _, left=exact: left.pop(0), text)
        spans.append((text, x0, y0, x1, y1))
    text, spans = arrange(spans)
    return PageData(seen.number, "text", text, spans)


def _join(rects: list[Box], spaced: list[bool]) -> list[Box]:
    """Join pieces of one word or phrase. Browsers place letters one by one, and a comma apart from its number.
    After a printed space (`spaced`) the next word may stand further off, but not as far as the next column."""
    joined: list[Box] = []
    for n, (left, bottom, right, top) in enumerate(rects):
        if joined:
            x0, y0, x1, y1 = joined[-1]
            height = max(y1 - y0, top - bottom)
            if min(y1, top) > max(y0, bottom) and -height < left - x1 < (1 if spaced[n - 1] else 0.4) * height:
                joined[-1] = min(x0, left), min(y0, bottom), max(x1, right), max(y1, top)
                continue
        joined.append((left, bottom, right, top))
    return joined


@cache
def ocr_engine(words: bool = True):
    """Finds the lines of a page and reads them. Without `words` it only finds them."""
    from rapidocr import RapidOCR

    threads = max(1, 8 // settings.ocr_workers)
    options = {"text_score": 0, "use_rec": words, "use_cls": words, "log_level": "error"}
    params = {f"Global.{name}": value for name, value in options.items()}
    return RapidOCR(params=params | {"EngineConfig.onnxruntime.intra_op_num_threads": threads})


def _scanned_page(path: Path, kind: Kind, number: int) -> PageData:
    image = ImageOps.autocontrast(page_image(path, kind, number, OCR_WIDTH), cutoff=1)
    pixels = np.asarray(image)[:, :, ::-1]
    found = ocr_engine()(pixels)
    if found.boxes is None:
        return PageData(number, "ocr", "", [], 0.0)
    lines = list(zip(found.boxes, found.txts, found.scores, strict=True))
    lines = _bangla(image, pixels, lines) or [line for line in lines if line[2] >= 0.5]
    if not lines:
        return PageData(number, "ocr", "", [], 0.0)
    quads, texts, scores = zip(*lines, strict=True)
    boxes = np.asarray(quads) / [image.width, image.height]
    low, high = boxes.min(axis=1), boxes.max(axis=1)
    spans = [(_clean(t), *map(float, a), *map(float, b)) for t, a, b in zip(texts, low, high, strict=True)]
    wide = boxes[(high - low)[:, 0] > 0.1]
    rise = (wide[:, 1] - wide[:, 0])[:, 1] / (wide[:, 1] - wide[:, 0])[:, 0]
    text, spans = arrange(spans, float(np.median(rise)) if len(rise) else 0)
    return PageData(number, "ocr", text, spans, round(float(np.mean(scores)), 3))


def _bangla(image: Image.Image, pixels: np.ndarray, lines: list[Line]) -> list[Line]:
    """The page read by an engine that knows Bangla, or nothing when there is none on it. The main engine takes Bangla
    digits for Latin ones and is sure of it, so its score means nothing on such a page."""
    doubtful = [box for box, _, score in lines if score < 0.8][:12]
    if not doubtful:
        return []
    small = image.resize((round(image.width * SHRINK), round(image.height * SHRINK)), Image.Resampling.LANCZOS)
    with PyTessBaseAPI(path=str(Path(__file__).parent / "tessdata"), lang="ben") as engine:

        def read(box: np.ndarray) -> tuple[str, float]:
            (x0, y0), (x1, y1) = (box.min(axis=0) - 4) * SHRINK, (box.max(axis=0) + 4) * SHRINK
            engine.SetImage(small.crop((max(0, x0), max(0, y0), x1, y1)))
            for mode in (PSM.SINGLE_LINE, PSM.RAW_LINE):  # the first is better but finds nothing in some lines
                engine.SetPageSegMode(mode)
                if text := engine.GetUTF8Text().strip():
                    break
            return re.sub(r"^ট ?(?=\d)", "৳ ", text), engine.MeanTextConf() / 100  # it does not know the taka sign

        if not any(len(BANGLA.findall(text)) > 3 and score > 0.8 for text, score in map(read, doubtful)):
            return []
        latin = {box.tobytes(): (text, score) for box, text, score in lines}
        result = []
        for box in ocr_engine(words=False)(pixels).boxes:  # the main engine leaves out lines that it cannot read
            other, sure = latin.get(box.tobytes(), ("", 0.0))
            text, score = read(box)
            latin_line = sure > 0.9 and re.search("[A-Za-z]{3}", other) and len(text) < 1.5 * len(other)
            if latin_line or not re.search("[ঀ-৿]", text):
                text, score = other, sure
            elif prefix := re.search(r"[A-Z]{2,5}(?=[-/])", other):  # as in INV-১২৩: it does not know Latin letters
                text = re.sub(r"\S+?(?=[-/]\d+$)", prefix[0], text)
            if text:
                result.append((box, text, score))
        return result


def _cell(value: object) -> str:
    if isinstance(value, float):
        value = round(value, 6)
        return str(int(value)) if value == int(value) else str(value)
    return "" if value is None else _clean(str(value))


def _sheets(path: Path, kind: Kind) -> list[tuple[str, list[list[str]]]]:
    try:
        if kind == "csv":
            raw = path.read_bytes()
            try:
                text = raw.decode("utf-8-sig")
            except UnicodeDecodeError:
                text = raw.decode("cp1252")
            try:
                dialect = csv.Sniffer().sniff(text[:10_000], delimiters=",;\t|")
            except csv.Error:
                dialect = csv.excel
            sheets = [("CSV", list(csv.reader(io.StringIO(text), dialect)))]
        else:
            if zipfile.is_zipfile(path):
                with zipfile.ZipFile(path) as archive:
                    if sum(item.file_size for item in archive.infolist()) > MAX_UNZIPPED:
                        raise Unreadable("The workbook is too large once unpacked.")
            book = CalamineWorkbook.from_path(path)
            sheets = [(name, book.get_sheet_by_name(name).to_python()) for name in book.sheet_names]
    except Unreadable:
        raise
    except Exception as error:
        raise Unreadable("The spreadsheet is damaged or password protected.") from error
    cleaned = [(name, [[_cell(v) for v in row] for row in rows]) for name, rows in sheets]
    filled = [(name, rows) for name, rows in cleaned if any(any(row) for row in rows)]
    if not filled:
        raise Unreadable("The spreadsheet has no data.")
    return filled


def _sheet_pages(path: Path, kind: Kind) -> Iterator[PageData]:
    number = 0
    for name, rows in _sheets(path, kind):
        for start in range(0, len(rows), ROWS_PER_PAGE):
            number += 1
            block = rows[start : start + ROWS_PER_PAGE]
            spans = [(v, x, y, x + 1, y + 1) for y, row in enumerate(block) for x, v in enumerate(row) if v]
            text = "\n".join(" | ".join(row) for row in block if any(row))
            yield PageData(number, "sheet", text, spans, sheet=name)
