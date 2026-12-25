"""Document processing, OCR and spreadsheets."""

import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

from app.readers import PageData, Unreadable, _join, arrange, count_pages, page_image, read_pages, sniff


def read(path: Path) -> list[PageData]:
    kind = sniff(path.read_bytes()[:4096], path.name)
    return list(read_pages(path, kind, 1, count_pages(path, kind)))


def test_digital_pdf_keeps_text_and_positions(samples: Path):
    (page,) = read(samples / "digital-00.pdf")
    truth = json.loads((samples / "labels.json").read_text())["digital-00.pdf"]["invoices"][0]
    assert page.source == "text" and truth["invoice_number"] in page.text
    assert all(0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1 for _, x0, y0, x1, y1 in page.spans)


def test_long_pdf_reads_every_page_and_any_range(samples: Path):
    pages = read(samples / "bundle-0.pdf")
    assert [p.number for p in pages] == list(range(1, len(pages) + 1)) and len(pages) > 8
    assert [p.number for p in read_pages(samples / "bundle-0.pdf", "pdf", 3, 5)] == [3, 4, 5]


@pytest.mark.parametrize("name", ["scan-clean-00.jpg", "scan-clean-01.png", "scan-clean-02.tiff", "scan-clean-03.pdf"])
def test_ocr_reads_every_image_format(samples: Path, name: str):
    page = read(samples / name)[0]
    truth = json.loads((samples / "labels.json").read_text())[name]["invoices"][0]
    assert page.source == "ocr" and page.confidence > 0.9
    assert truth["invoice_number"] in page.text and truth["supplier_name"] in page.text


def test_ocr_reads_poor_scans(samples: Path):
    labels = json.loads((samples / "labels.json").read_text())
    names = [name for name in labels if name.startswith("scan-harsh")]
    texts = {name: read(samples / name)[0].text for name in names}
    found = sum(labels[n]["invoices"][0]["invoice_number"][-5:] in texts[n] for n in names)
    assert found >= len(names) - 1


def test_multi_page_tiff(samples: Path):
    assert len(read(samples / "scan-many.tiff")) == 3


def test_ocr_gives_the_same_text_from_many_threads(samples: Path):
    names = ["scan-clean-00.jpg", "scan-clean-01.png", "scan-clean-04.jpg", "scan-clean-05.png"]
    alone = [read(samples / name)[0].text for name in names]
    with ThreadPoolExecutor(4) as pool:
        assert list(pool.map(lambda name: read(samples / name)[0].text, names)) == alone


def test_tilted_rows_stay_together():
    spans = [("Total", 0.1, 0.50, 0.2, 0.52), ("9.00", 0.8, 0.535, 0.9, 0.555), ("Tax", 0.1, 0.53, 0.2, 0.55)]
    assert arrange(spans, slope=0.05)[0].split("\n") == ["Total   9.00", "Tax"]


@pytest.mark.parametrize("name", ["register-0.xlsx", "register-1.xls", "register-2.csv"])
def test_spreadsheet_formats(samples: Path, name: str):
    pages = read(samples / name)
    truth = json.loads((samples / "labels.json").read_text())[name]["invoices"]
    text = "\n".join(p.text for p in pages)
    assert all(p.source == "sheet" for p in pages) and all(i["invoice_number"] in text for i in truth)


def test_every_sheet_is_read(samples: Path):
    assert [p.sheet for p in read(samples / "register-0.xlsx")] == ["January", "February"]


def test_csv_with_semicolons_and_old_encoding(tmp_path: Path):
    path = tmp_path / "export.csv"
    path.write_bytes("Rechnung;Lieferant\nR-1;Müller\n".encode("cp1252"))
    assert read(path)[0].text == "Rechnung | Lieferant\nR-1 | Müller"


@pytest.mark.parametrize(
    ("name", "reason"),
    [
        ("broken-locked.pdf", "password"),
        ("broken-cut.pdf", "damaged"),
        ("broken-empty.pdf", "empty"),
        ("broken-fake.pdf", "not a valid PDF"),
        ("broken-photo.png", "damaged"),
        ("broken-book.xlsx", "damaged"),
    ],
)
def test_broken_files_say_what_is_wrong(samples: Path, name: str, reason: str):
    with pytest.raises(Unreadable, match=reason):
        read(samples / name)


def test_unsupported_and_disguised_files():
    with pytest.raises(Unreadable, match="Unsupported"):
        sniff(b"hello", "notes.docx")
    with pytest.raises(Unreadable, match="not a valid PNG"):
        sniff(b"%PDF-1.7", "photo.png")


def test_page_image_has_the_asked_width(samples: Path):
    assert page_image(samples / "digital-00.pdf", "pdf", 1, 700).width in (700, 701)  # PDFium rounds up


@pytest.mark.parametrize(("name", "source"), [("challan.pdf", "text"), ("challan.jpg", "ocr")])
def test_bangla_pages(name: str, source: str):
    page = read(Path(__file__).parent / "files" / name)[0]
    number, total = {"text": ("INV-৬৮১৬৮", "৳ ৮,২০,৭০৪.৪০"), "ocr": ("৪২৬৭৪", "৳ ৬,১৫,৭০৩.১০")}[source]
    assert page.source == source and number in page.text and total in page.text and "ক্রেতার নাম" in page.text


def test_pieces_of_a_word_are_joined_but_columns_are_not():
    pieces = [(0, 0, 10, 10), (9, 0, 20, 10), (21, -2, 23, 2), (60, 0, 70, 10)]  # two letters, a comma, a column
    assert _join(pieces, [False] * 4) == [(0, -2, 23, 10), (60, 0, 70, 10)]
    words = [(0, 0, 10, 10), (17, 0, 27, 10), (40, 0, 50, 10)]  # a letter, the next word, a column
    assert _join(words, [True] * 3) == [(0, 0, 27, 10), (40, 0, 50, 10)] and len(_join(words, [False] * 3)) == 3
