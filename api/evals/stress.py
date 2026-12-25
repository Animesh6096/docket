"""One very long PDF through the running app: python -m evals.stress 1000 [--scanned]

Start the API and one worker first. Writes evals/results/stress-*.json."""

import argparse
import json
import random
import tempfile
import time
from pathlib import Path

import httpx

from app.config import settings
from app.readers import count_pages
from evals.samples import make_invoice, make_pdf, scan


def build(path: Path, pages: int, scanned: bool) -> list[dict]:
    """Invoices of one page or more until the document is long enough. A scanned one repeats 50 different pages."""
    rng = random.Random(pages)
    if scanned:
        distinct = [make_invoice(rng, lines=5) for _ in range(50)]
        images = [scan(make_pdf(path, [invoice]), rng, harsh=False)[0] for invoice in distinct]
        images[0].save(path, save_all=True, append_images=(images * (pages // 50))[1:pages], resolution=200)
        return (distinct * (pages // 50))[:pages]
    invoices = [make_invoice(rng, lines=rng.randint(1, 60)) for _ in range(pages)]
    low, high = 1, pages
    while low < high:  # the most invoices that fit
        middle = (low + high + 1) // 2
        fits = count_pages(make_pdf(path, invoices[:middle]), "pdf") <= pages
        low, high = (middle, high) if fits else (low, middle - 1)
    make_pdf(path, invoices[:low])
    return invoices[:low]


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("pages", type=int)
    parser.add_argument("--scanned", action="store_true")
    args = parser.parse_args()
    api = httpx.Client(base_url="http://localhost:8000/api", timeout=120)
    login = {"email": settings.admin_email, "password": settings.admin_password}
    extractor = api.post("/login", json=login).raise_for_status().json()["extractor"]
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / f"stress-{args.pages}{'-scanned' if args.scanned else ''}.pdf"
        expected = build(path, args.pages, args.scanned)
        size = path.stat().st_size
        began = time.perf_counter()
        sent = api.post("/documents", files=[("files", (path.name, path.read_bytes()))]).raise_for_status().json()[0]
    assert sent["document"], sent["error"]
    accepted, read = time.perf_counter() - began, None
    while (doc := api.get(f"/documents/{sent['document']['id']}").json())["status"] not in ("done", "failed"):
        read = read or (time.perf_counter() - began if doc["status"] == "extracting" else None)
        time.sleep(0.5)
    wall = time.perf_counter() - began
    found = [
        i
        for offset in range(0, doc["invoices"], 1000)
        for i in api.get("/invoices", params={"document_id": doc["id"], "limit": 1000, "offset": offset}).json()[
            "items"
        ]
    ]
    right = {(i["invoice_number"], str(i["total"])) for i in expected}
    report = {
        "extractor": extractor, "scanned": args.scanned, "pages": doc["page_count"], "megabytes": round(size / 1e6, 1),
        "status": doc["status"], "problems": len(doc["problems"]), "accepted_after": accepted, "read_after": read,
        "seconds": wall, "pages_per_second": doc["page_count"] / wall, "invoices_expected": len(expected),
        "invoices_found": len(found),
        "number_and_total_right": sum((i["invoice_number"], i["total"]) in right for i in found),
    }  # fmt: skip
    Path(f"evals/results/{path.stem}.json").write_text(json.dumps(report, indent=1))
    print(json.dumps(report, indent=1))
