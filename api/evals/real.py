"""Download the public labelled set: 74 invoice scans (test and validation splits) by Katana ML, MIT licence.
Two of the 76 rows in those splits have no labels and are skipped."""

import io
import json
import re
from pathlib import Path

import httpx
from PIL import Image

from app.values import parse_amount, parse_date

ROWS = "https://datasets-server.huggingface.co/rows?dataset=katanaml-org/invoices-donut-data-v1&config=default"
ADDRESS = re.compile(r"\s+(?=\d|Unit \d|PSC \d|US[A-Z]{1,5} )")  # labels run the address on after the name


def label(parsed: dict) -> dict:
    head, total = parsed["header"], parsed["summary"]
    return {
        "invoice_number": head["invoice_no"],
        "invoice_date": parse_date(head["invoice_date"], us_order=True),
        "supplier_name": ADDRESS.split(head["seller"], maxsplit=1)[0],
        "customer_name": ADDRESS.split(head["client"], maxsplit=1)[0],
        "subtotal": parse_amount(total["total_net_worth"]),
        "tax": parse_amount(total["total_vat"]),
        "total": parse_amount(total["total_gross_worth"]),
        "line_items": [
            {
                "description": item.get("item_desc"),
                "quantity": parse_amount(item.get("item_qty")),
                "unit_price": parse_amount(item.get("item_net_price")),
                "amount": parse_amount(item.get("item_net_worth")),
            }
            for item in parsed["items"]
        ],
    }


def download(folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    labels = {}
    with httpx.Client(timeout=60) as client:
        for split, size in (("test", 26), ("validation", 50)):
            for offset in range(0, size, 25):
                rows = client.get(f"{ROWS}&split={split}&offset={offset}&length=25").raise_for_status().json()["rows"]
                for row in rows:
                    truth = json.loads(row["row"]["ground_truth"])["gt_parse"]
                    if "header" not in truth:
                        continue
                    name = f"{split}-{row['row_idx']:02}.jpg"
                    image = Image.open(io.BytesIO(client.get(row["row"]["image"]["src"]).content))
                    image.convert("RGB").save(folder / name, quality=88)
                    invoice = label(truth)
                    labels[name] = {"readable": True, "invoices": [invoice], "planted": None}
    (folder / "labels.json").write_text(json.dumps(labels, default=str, indent=1))


if __name__ == "__main__":
    download(Path("evals/data/real"))
