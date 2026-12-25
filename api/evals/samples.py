"""Makes labelled documents of every supported type. The same seed always gives the same files and answers."""

import csv
import json
import random
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

import numpy as np
import openpyxl
import pypdfium2 as pdfium
import xlwt
from PIL import Image, ImageFilter
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen.canvas import Canvas

CENT = Decimal("0.01")
SUPPLIERS = [
    "Northwind Paper Co",
    "Halden Tools Ltd",
    "Brightwater Foods",
    "Koval Electronics",
    "Marlow & Finch LLP",
    "Osterberg Metall GmbH",
    "Pinecrest Office Supply",
    "Tidemark Logistics",
]
CUSTOMERS = [
    "Acorn Dental Group",
    "Riverside School Trust",
    "Lumen Hotels Inc",
    "Cobalt Studios",
    "Fairview Clinic",
    "Delmar Construction",
]
GOODS = [
    "A4 copy paper 80gsm",
    "Cordless drill 18V",
    "Frozen berries 5kg",
    "USB-C hub 7 port",
    "Contract review",
    "Steel bracket M8",
    "Ergonomic desk chair",
    "Pallet delivery zone 2",
    "LED panel light",
    "Safety gloves size L",
    "Coffee beans 1kg",
    "Network cable 10m",
]
STYLES = {
    "us": ("USD", "$", "%m/%d/%Y", "INVOICE", "Invoice No:", "Date:", "Sales Tax", "Bill To:"),
    "euro": ("EUR", "€", "%d.%m.%Y", "Invoice", "Invoice number", "Issue date", "VAT 19%", "Customer"),
    "uk": ("GBP", "£", "%d %B %Y", "TAX INVOICE", "Invoice #", "Invoice date", "VAT", "Invoice to"),
}


def make_invoice(rng: random.Random, style: str | None = None, lines: int | None = None) -> dict:
    style = style or rng.choice(list(STYLES))
    items = []
    for name in rng.choices(GOODS, k=lines or rng.randint(1, 7)):
        quantity, price = Decimal(rng.randint(1, 40)), Decimal(rng.randint(150, 90_000)) / 100
        items.append({"description": name, "quantity": quantity, "unit_price": price, "amount": quantity * price})
    subtotal = sum((i["amount"] for i in items), Decimal(0))
    tax = (subtotal * {"us": 8, "euro": 19, "uk": 20}[style] / 100).quantize(CENT)
    return {
        "style": style,
        "invoice_number": f"{rng.choice(['INV', 'SI', 'F'])}-{rng.randint(10_000, 99_999)}",
        "invoice_date": date(2024, 1, 1) + timedelta(days=rng.randint(0, 700)),
        "supplier_name": rng.choice(SUPPLIERS),
        "customer_name": rng.choice(CUSTOMERS),
        "subtotal": subtotal,
        "tax": tax,
        "total": subtotal + tax,
        "currency": STYLES[style][0],
        "line_items": items,
    }


def money(value: Decimal, style: str) -> str:
    text = f"{value:,.2f}"
    if style == "euro":
        return text.translate(str.maketrans(",.", ".,")) + " €"
    return STYLES[style][1] + text


def draw(canvas: Canvas, invoice: dict) -> int:
    """Draw one invoice over as many pages as it needs. Fields that are None are not printed. Returns the page count."""
    _, _, date_format, title, number, day, tax, customer = STYLES[invoice["style"]]
    style, (width, height) = invoice["style"], A4
    canvas.setFont("Helvetica-Bold", 17)
    canvas.drawString(50, height - 60, invoice["supplier_name"])
    canvas.drawRightString(width - 50, height - 60, title)
    canvas.setFont("Helvetica", 10)
    canvas.drawString(
        50, height - 76, "14 Harbour Street, " + {"us": "Boston, USA", "euro": "Hamburg", "uk": "Leeds"}[style]
    )
    y = height - 120
    for name, value in (
        (number, invoice["invoice_number"]),
        (day, invoice["invoice_date"] and invoice["invoice_date"].strftime(date_format)),
        ("Purchase order", "PO-7781"),
    ):
        if value:
            canvas.drawString(340, y, name)
            canvas.drawString(440, y, value)
            y -= 16
    if invoice["customer_name"]:
        canvas.drawString(50, height - 120, customer)
        canvas.setFont("Helvetica-Bold", 11)
        canvas.drawString(50, height - 136, invoice["customer_name"])
    pages, y = 1, height - 210

    def head(y: float) -> None:
        canvas.setFont("Helvetica-Bold", 10)
        canvas.drawString(50, y, "Description")
        for x, name in ((340, "Qty"), (430, "Unit price"), (545, "Amount")):
            canvas.drawRightString(x, y, name)
        canvas.line(50, y - 5, 545, y - 5)
        canvas.setFont("Helvetica", 10)

    head(y)
    for item in invoice["line_items"]:
        y -= 20
        if y < 110:
            canvas.drawRightString(545, 40, f"Page {pages}")
            canvas.showPage()
            pages, y = pages + 1, height - 100
            canvas.setFont("Helvetica", 10)
            canvas.drawString(
                50, height - 60, f"{invoice['supplier_name']}   {number} {invoice['invoice_number']} (continued)"
            )
            head(y)
            y -= 20
        canvas.drawString(50, y, item["description"])
        canvas.drawRightString(340, y, str(item["quantity"]))
        canvas.drawRightString(430, y, money(item["unit_price"], style))
        canvas.drawRightString(545, y, money(item["amount"], style))
    y -= 14
    for name, value in (("Subtotal", invoice["subtotal"]), (tax, invoice["tax"]), ("Total due", invoice["total"])):
        if value is not None:
            y -= 17
            canvas.drawString(380, y, name)
            canvas.drawRightString(545, y, money(value, style))
    canvas.showPage()
    return pages


def note(canvas: Canvas, title: str, body: list[str]) -> None:
    canvas.setFont("Helvetica-Bold", 14)
    canvas.drawString(50, 760, title)
    canvas.setFont("Helvetica", 11)
    for at, line in enumerate(body):
        canvas.drawString(50, 720 - at * 18, line)
    canvas.showPage()


def make_pdf(path: Path, invoices: list[dict], extras: bool = False, password: str | None = None) -> Path:
    canvas = Canvas(str(path), pagesize=A4, encrypt=password, invariant=1)
    if extras:
        note(canvas, "Cover letter", ["Dear customer,", "please find this month's paperwork enclosed.", "Kind regards"])
    for invoice in invoices:
        draw(canvas, invoice)
    if extras:
        note(
            canvas, "Terms and conditions", [f"{n}. Goods stay our property until paid in full." for n in range(1, 20)]
        )
    canvas.save()
    return path


def scan(pdf: Path, rng: random.Random, harsh: bool) -> list[Image.Image]:
    """Photograph a PDF badly: tilt, blur, noise and grey paper."""
    images = []
    for page in pdfium.PdfDocument(pdf):
        image = page.render(scale=1.5 if harsh else 2.2).to_pil().convert("L")
        tilt = rng.uniform(-2.5, 2.5) if harsh else rng.uniform(-0.8, 0.8)
        image = image.rotate(tilt, expand=True, fillcolor=255, resample=Image.Resampling.BICUBIC)
        image = image.filter(ImageFilter.GaussianBlur(0.9 if harsh else 0.5))
        noise = np.random.default_rng(rng.randint(0, 9999)).normal(0, 16 if harsh else 7, (image.height, image.width))
        pixels = np.asarray(image, dtype=float) * (0.72 if harsh else 0.92) + 30 * harsh + noise
        images.append(Image.fromarray(pixels.clip(0, 255).astype("uint8")).convert("RGB"))
    return images


REGISTER = ["Invoice No", "Invoice Date", "Supplier", "Customer", "Subtotal", "Tax", "Total", "Currency"]
KEYS = ["invoice_number", "invoice_date", "supplier_name", "customer_name", "subtotal", "tax", "total", "currency"]


def register_rows(invoices: list[dict]) -> list[list]:
    return [REGISTER, *([invoice[key] for key in KEYS] for invoice in invoices)]


def save_rows(path: Path, sheets: dict[str, list[list]]) -> Path:
    if path.suffix == ".csv":
        with path.open("w", newline="") as file:
            csv.writer(file).writerows(next(iter(sheets.values())))
    elif path.suffix == ".xlsx":
        book = openpyxl.Workbook()
        book.remove(book.active)
        for name, rows in sheets.items():
            sheet = book.create_sheet(name)
            for row in rows:
                sheet.append(row)
        book.save(path)
    else:
        old = xlwt.Workbook()
        for name, rows in sheets.items():
            sheet = old.add_sheet(name)
            for y, row in enumerate(rows):
                for x, value in enumerate(row):
                    sheet.write(y, x, str(value) if isinstance(value, date) else value)
        old.save(str(path))
    return path


LEDGER = {
    "match": 5,
    "differs": 2,
    "left_only": 1,
    "right_only": 1,
}  # what comparing bundle-0.pdf with ledger.xlsx finds


def make_dataset(folder: Path, seed: int = 7) -> dict[str, dict]:
    """Write 56 files plus labels.json. Labels hold the true invoices, or `readable: false` for broken files."""
    rng = random.Random(seed)
    folder.mkdir(parents=True, exist_ok=True)
    labels: dict[str, dict] = {}

    def add(name: str, invoices: list[dict], planted: str | None = None) -> None:
        labels[name] = {"readable": True, "invoices": invoices, "planted": planted}

    firsts, bundles = [], []
    for n in range(15):
        invoice = make_invoice(rng, list(STYLES)[n % 3])
        make_pdf(folder / f"digital-{n:02}.pdf", [invoice])
        add(f"digital-{n:02}.pdf", [invoice])
        firsts.append(invoice)
    for n in range(3):
        invoice = make_invoice(rng, lines=70)
        make_pdf(folder / f"long-{n}.pdf", [invoice])
        add(f"long-{n}.pdf", [invoice])
    for n in range(2):
        bundle = [make_invoice(rng, lines=rng.choice([3, 5, 40])) for _ in range(8)]
        make_pdf(folder / f"bundle-{n}.pdf", bundle, extras=True)
        add(f"bundle-{n}.pdf", bundle)
        bundles.append(bundle)
    for n in range(14):
        invoice, harsh = make_invoice(rng, list(STYLES)[n % 3]), n >= 7
        name = f"scan-{'harsh' if harsh else 'clean'}-{n:02}{('.jpg', '.png', '.tiff', '.pdf')[n % 4]}"
        images = scan(make_pdf(folder / "tmp.pdf", [invoice]), rng, harsh)
        images[0].save(folder / name, save_all=n % 4 > 1, append_images=images[1:]) if n % 4 > 1 else images[0].save(
            folder / name, quality=55
        )
        add(name, [invoice])
    pair = [make_invoice(rng, lines=3) for _ in range(3)]
    images = scan(make_pdf(folder / "tmp.pdf", pair), rng, False)
    images[0].save(folder / "scan-many.tiff", save_all=True, append_images=images[1:])
    add("scan-many.tiff", pair)
    for n, suffix in enumerate((".xlsx", ".xls", ".csv") * 2):
        invoices = [make_invoice(rng) | {"line_items": []} for _ in range(12)]
        half = {"January": register_rows(invoices[:6]), "February": register_rows(invoices[6:])}
        sheets = half if n == 0 else {"Register": register_rows(invoices)}
        save_rows(folder / f"register-{n}{suffix}", sheets)
        add(f"register-{n}{suffix}", invoices)
    detailed = [make_invoice(rng, lines=4) for _ in range(6)]
    rows = [[*REGISTER, "Description", "Qty", "Unit Price", "Line Total"]]
    rows += [[*(i[k] for k in KEYS), *line.values()] for i in detailed for line in i["line_items"]]
    save_rows(folder / "lines.xlsx", {"Export": rows})
    add("lines.xlsx", detailed)
    faults = {
        "total_mismatch": lambda i: i.update(total=i["total"] + 90),
        "line_math": lambda i: i["line_items"][0].update(amount=i["line_items"][0]["amount"] + 9),
        "missing_number": lambda i: i.update(invoice_number=None),
        "missing_date": lambda i: i.update(invoice_date=None),
        "missing_customer": lambda i: i.update(customer_name=None),
        "missing_tax": lambda i: i.update(tax=None),
    }
    for name, plant in faults.items():
        invoice = make_invoice(rng, lines=3)
        plant(invoice)
        make_pdf(folder / f"fault-{name}.pdf", [invoice])
        add(f"fault-{name}.pdf", [invoice], name)
    ledger = [dict(invoice, line_items=[]) for invoice in bundles[0][1:]] + [make_invoice(rng) | {"line_items": []}]
    ledger[0]["total"] += 100
    ledger[1]["invoice_date"] += timedelta(days=30)
    save_rows(folder / "ledger.xlsx", {"Ledger": register_rows(ledger)})  # cross-check of bundle-0.pdf, see LEDGER
    add("ledger.xlsx", ledger)
    scan(make_pdf(folder / "tmp.pdf", [firsts[1]]), rng, False)[0].save(folder / "resent.jpg", quality=60)
    add("resent.jpg", [firsts[1]])  # the invoice of digital-01.pdf arriving a second time
    whole = make_pdf(folder / "tmp.pdf", [make_invoice(rng)]).read_bytes()
    make_pdf(folder / "broken-locked.pdf", [make_invoice(rng)], password="secret")
    broken = {
        "broken-cut.pdf": whole[:200],
        "broken-empty.pdf": b"",
        "broken-fake.pdf": b"MZ this is a program",
        "broken-photo.png": b"\x89PNG\r\n\x1a\n" + bytes(200),
        "broken-book.xlsx": b"PK\x03\x04" + bytes(200),
    }
    for name, content in broken.items():
        (folder / name).write_bytes(content)
    for name in ("broken-locked.pdf", *broken):
        labels[name] = {"readable": False, "invoices": [], "planted": None}
    (folder / "tmp.pdf").unlink()
    (folder / "labels.json").write_text(json.dumps(labels, default=str, indent=1))
    return labels


if __name__ == "__main__":
    print(len(make_dataset(Path("evals/data/synthetic"))), "files written")
