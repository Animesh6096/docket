"""Makes labelled Bangladeshi documents: Bangla and English, taka, lakh commas and the VAT form Mushak 6.3.

Bangla letters join and reorder, so a real browser draws the pages. Needs `make setup` to have run.
"""

import json
import random
import re
import subprocess
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

from evals.samples import CENT, KEYS, save_rows, scan

WEB = Path(__file__).parents[2] / "web"
FONT = (WEB / "node_modules/@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-400-normal.woff2").as_uri()
BANGLA = str.maketrans("0123456789", "০১২৩৪৫৬৭৮৯")
MONTHS = ["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"]
STYLES = ("mushak", "memo", "mixed", "english")  # mixed is the same form in Bangla with English digits
NAMES = {
    "bn": (
        ["মেঘনা ট্রেডার্স", "সোনালী স্টেশনারি", "রূপসা ইলেকট্রনিক্স", "ঢাকা প্রিন্টিং হাউস"],
        ["পদ্মা ক্লিনিক লিমিটেড", "আলোকিত বিদ্যালয়", "যমুনা কনস্ট্রাকশন", "সবুজ রেস্তোরাঁ"],
        ["এ৪ কাগজ ৮০ গ্রাম", "বলপয়েন্ট কলম", "এলইডি বাতি", "সিলিং ফ্যান", "অফিস চেয়ার", "ছাপার কালি", "চা পাতা ১ কেজি"],
    ),
    "en": (
        ["Meghna Traders", "Rupsha Electronics Ltd", "Karnaphuli Packaging", "Dhaka Printing House"],
        ["Padma Clinic Limited", "Alokito School", "Jamuna Construction", "Sylhet Tea Stall"],
        ["A4 paper 80 gsm", "Ceiling fan 56 inch", "LED bulb 12W", "Corrugated carton", "Office chair", "Printer ink"],
    ),
}


def lakh(value: Decimal) -> str:
    """1234567.5 as 12,34,567.50, the way Bangladesh groups digits."""
    whole, cents = f"{value:.2f}".split(".")
    head, tail = whole[:-3], whole[-3:]
    pairs = [head[max(0, at - 2) : at] for at in range(len(head), 0, -2)][::-1]
    return ",".join([*pairs, tail]) + "." + cents


def make(rng: random.Random, style: str) -> dict:
    suppliers, customers, goods = NAMES["en" if style == "english" else "bn"]
    lines = []
    for name in rng.sample(goods, rng.randint(2, 5)):
        quantity, price = Decimal(rng.randint(2, 60)), Decimal(rng.randint(20, 9000))
        lines.append({"description": name, "quantity": quantity, "unit_price": price, "amount": quantity * price})
    subtotal = sum((line["amount"] for line in lines), Decimal(0))
    tax = None if style == "memo" else (subtotal * 15 / 100).quantize(CENT)
    return {
        "invoice_number": f"{rng.randint(1000, 99999)}" if style == "memo" else f"INV-{rng.randint(1000, 99999)}",
        "invoice_date": date(2024, 1, 1) + timedelta(days=rng.randint(0, 700)),
        "supplier_name": rng.choice(suppliers),
        "customer_name": rng.choice(customers),
        "subtotal": None if style == "memo" else subtotal,
        "tax": tax,
        "total": subtotal + (tax or 0),
        "currency": "BDT",
        "line_items": lines,
    }


def html(invoice: dict, style: str) -> str:
    day, lines = invoice["invoice_date"], invoice["line_items"]
    if style == "english":
        title, address = "TAX INVOICE", "House 12, Road 5, Dhanmondi, Dhaka 1205, Bangladesh. BIN: 001234567-0101"
        labels = ("Invoice No.", f"{day:%d/%m/%Y}", "Date", "Bill To", "Sub Total", "VAT (15%)", "Grand Total")
        heads, show = ("SL", "Description", "Qty", "Rate", "Amount"), lambda v: f"Tk {lakh(v)}"
        close = f"Tk {lakh(invoice['total'])}"
    else:
        title = "মূসক-৬.৩<br>কর চালানপত্র" if style != "memo" else "ক্যাশ মেমো"
        address = "১২ মতিঝিল বাণিজ্যিক এলাকা, ঢাকা-১০০০" + ("<br>বিআইএন: ০০১২৩৪৫৬৭-০১০১" if style != "memo" else "")
        printed = f"{day:%d/%m/%Y}" if style != "memo" else f"{day.day} {MONTHS[day.month - 1]} {day.year}"
        number = "চালানপত্র নম্বর" if style != "memo" else "মেমো নং"
        labels = (number, printed, "তারিখ", "ক্রেতার নাম", "মোট মূল্য", "মূসক (১৫%)", "সর্বমোট")
        heads, show = ("ক্রমিক", "পণ্যের বিবরণ", "পরিমাণ", "একক মূল্য", "মোট মূল্য"), lambda v: f"৳ {lakh(v)}"
        close = f"৳ {lakh(invoice['total'])}" if style != "memo" else f"{lakh(invoice['total'])[:-3]}/- টাকা"
    number, printed, date_label, customer, subtotal, tax, total = labels
    rows = "".join(
        f"<tr><td>{n}<td>{line['description']}<td>{line['quantity']}<td>{show(line['unit_price'])}"
        f"<td>{show(line['amount'])}"
        for n, line in enumerate(lines, 1)
    )
    sums = [
        (subtotal, invoice["subtotal"] and show(invoice["subtotal"])),
        (tax, invoice["tax"] and show(invoice["tax"])),
    ]
    foot = "".join(f"<tr><td colspan=4>{k}<td>{v}" for k, v in [*sums, (total, close)] if v)
    page = f"""<h1>{invoice["supplier_name"]}</h1><p>{address}</p><h2>{title}</h2>
      <p>{number}: {invoice["invoice_number"]}</p><p>{date_label}: {printed}</p>
      <p>{customer}: {invoice["customer_name"]}</p>
      <table><tr><th>{"<th>".join(heads)}</tr>{rows}{foot}</table>"""
    if style in ("mushak", "memo"):
        page = "".join(
            part if part.startswith("<") else part.translate(BANGLA) for part in re.split(r"(<[^>]*>)", page)
        )
    return f"""<!doctype html><meta charset=utf-8><style>
      @font-face {{ font-family: Bangla; src: url({FONT}) }}
      body {{ font: 15px/1.6 Arial, Bangla; margin: 40px }} h2 {{ text-align: center }}
      table {{ width: 100%; border-collapse: collapse }} td, th {{ border: 1px solid #555; padding: 5px 9px }}
      td:nth-child(n+3), td[colspan], td[colspan]+td {{ text-align: right }}</style>{page}"""


def draw(invoice: dict, style: str, path: Path) -> Path:
    source = path.with_suffix(".html")
    source.write_text(html(invoice, style))
    command = ["npx", "playwright", "pdf", "--paper-format", "A4", source.resolve().as_uri(), str(path.resolve())]
    subprocess.run(command, cwd=WEB, check=True, capture_output=True)
    source.unlink()
    return path


HEADS = ["চালান নম্বর", "তারিখ", "সরবরাহকারী", "ক্রেতা", "উপমোট", "ভ্যাট", "সর্বমোট", "মুদ্রা"]


def make_dataset(folder: Path, seed: int = 21) -> dict[str, dict]:
    rng = random.Random(seed)
    folder.mkdir(parents=True, exist_ok=True)
    labels: dict[str, dict] = {}
    for style in STYLES:
        for n in range(4):
            invoice = make(rng, style)
            draw(invoice, style, folder / f"{style}-{n}.pdf")
            labels[f"{style}-{n}.pdf"] = [invoice]
        for n in range(4):
            invoice, name = make(rng, style), f"scan-{style}-{n}{('.jpg', '.png', '.tiff', '.pdf')[n]}"
            image = scan(draw(invoice, style, folder / "tmp.pdf"), rng, harsh=n == 3)[0]
            image.save(folder / name)
            labels[name] = [invoice]
    listed = [make(rng, "mushak") | {"line_items": []} for _ in range(10)]
    for suffix in (".xlsx", ".csv"):
        save_rows(folder / f"register{suffix}", {"হিসাব": [HEADS, *([i[k] for k in KEYS] for i in listed)]})
        labels[f"register{suffix}"] = listed
    printed = [[str(i[k]).translate(BANGLA) for k in KEYS] for i in listed]
    save_rows(folder / "register-digits.csv", {"হিসাব": [HEADS, *printed]})
    labels["register-digits.csv"] = listed
    (folder / "tmp.pdf").unlink()
    full = {name: {"readable": True, "invoices": invoices, "planted": None} for name, invoices in labels.items()}
    (folder / "labels.json").write_text(json.dumps(full, default=str, indent=1, ensure_ascii=False))
    return full


if __name__ == "__main__":
    print(len(make_dataset(Path("evals/data/bangla"))), "files written")
