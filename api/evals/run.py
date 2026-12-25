"""Measure the pipeline against labelled documents and write a JSON result. See docs/EVALUATION.md.

python -m evals.run synthetic --extractor rules
python -m evals.run real --extractor api --model claude-haiku-5-5
"""

import argparse
import json
import statistics
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from decimal import Decimal
from pathlib import Path

from rapidfuzz import fuzz

from app import llm
from app.checks import check
from app.config import settings
from app.extract import extract, settle, split
from app.models import Invoice
from app.readers import PageData, Unreadable, count_pages, page_image, read_pages, sniff
from app.tasks import RETRIES

FIELDS = ("invoice_number", "invoice_date", "supplier_name", "customer_name", "subtotal", "tax", "total", "currency")


def process(path: Path) -> dict:
    """The steps the worker runs, without the database."""
    began = time.perf_counter()
    kind = sniff(path.read_bytes()[:4096], path.name)
    pages = [p for p in read_pages(path, kind, 1, count_pages(path, kind)) if isinstance(p, PageData)]
    read = time.perf_counter()
    if pages[0].sheet:
        names = dict.fromkeys(p.sheet for p in pages)
        groups = [[p for p in pages if p.sheet == name] for name in names]
    else:
        groups = [[p for p in pages if a <= p.number <= b] for a, b in split(pages)]
    invoices, usages = [], []
    for group in groups:
        drafts, usage = extract(group, lambda n: page_image(path, kind, n, 1568))
        usages += [usage] if usage else []
        invoices += [Invoice(first_page=1, last_page=1, **settle(draft, group)) for draft in drafts]
    scores = {p.number: p.confidence for p in pages}
    return {
        "invoices": invoices,
        "findings": [list(check(invoice, scores)) for invoice in invoices],
        "pages": len(pages),
        "read_seconds": read - began,
        "seconds": time.perf_counter() - began,
        "tokens": Counter({k: sum(u.get(k, 0) for u in usages) for k in ("input_tokens", "output_tokens", "cost")}),
    }


def agrees(field: str, expected: str, got: object) -> bool:
    if isinstance(got, Decimal):
        return abs(Decimal(expected) - got) < Decimal("0.005")
    if isinstance(got, date):
        return expected == got.isoformat()
    if field.endswith("_name") or field == "description":
        return fuzz.ratio(expected.casefold(), str(got).casefold()) >= 90
    return expected.replace(" ", "") == str(got).replace(" ", "")


def pair_up(expected: list[dict], got: list[Invoice]) -> list[tuple[dict, Invoice | None]]:
    left, pairs = list(got), []
    for truth in expected:
        best = next((g for g in left if g.invoice_number == truth["invoice_number"]), None)
        if best is None and len(expected) == 1 and left:
            best = left[0]
        if best:
            left.remove(best)
        pairs.append((truth, best))
    return pairs


def measure(folder: Path, only: str) -> dict:
    labels = {n: v for n, v in json.loads((folder / "labels.json").read_text()).items() if n.startswith(only)}
    fields: dict[str, Counter] = {f: Counter() for f in (*FIELDS, "line_items")}
    misses, errors, results = [], {}, {}
    retried: Counter = Counter()

    def attempt(name: str) -> tuple[str, dict | Exception]:
        began = time.perf_counter()
        for tries in range(RETRIES + 1):  # as the queue does, so a busy provider counts the way it does in the product
            try:
                return name, process(folder / name) | {"seconds": time.perf_counter() - began}
            except Unreadable as error:
                return name, error
            except Exception as error:  # noqa: BLE001 - a failure is a measurement here
                if tries == RETRIES:
                    return name, error
                retried[name] += 1
                time.sleep(4 ** (tries + 1))

    began = time.perf_counter()
    with ThreadPoolExecutor(4) as pool:
        for name, result in pool.map(attempt, labels):
            results[name] = result
    wall = time.perf_counter() - began

    alarms: Counter = Counter()
    unnoticed = refused = extra = invoices = clean = false_alarms = planted = caught = 0
    done = {n: r for n, r in results.items() if isinstance(r, dict)}
    for name, truth in labels.items():
        result = results[name]
        if not truth["readable"]:
            refused += isinstance(result, Unreadable)
            continue
        if not isinstance(result, dict):
            errors[name] = f"{type(result).__name__}: {result}"[:200]
        got = result["invoices"] if isinstance(result, dict) else []
        for at, invoice in enumerate(got):
            invoice.id = at
        extra += max(0, len(got) - len(truth["invoices"]))
        for expected, invoice in pair_up(truth["invoices"], got):
            invoices += 1
            for field in FIELDS:
                if field not in expected:
                    continue
                want, have = expected[field], getattr(invoice, field, None)
                if want is None:
                    outcome = "correct" if have is None else "invented"
                else:
                    outcome = "missing" if have is None else "correct" if agrees(field, want, have) else "wrong"
                fields[field][outcome] += 1
                if outcome != "correct":
                    alarmed = invoice is None or any(f[1] == "error" for f in result["findings"][invoice.id])
                    unnoticed += not alarmed
                    misses.append([name, field, outcome, want, str(have)])
            rows = (
                [{k: v and Decimal(v) if k != "description" else v for k, v in i.items()} for i in invoice.line_items]
                if invoice
                else []
            )  # noqa: E501
            for want in expected["line_items"]:
                known = {k: v for k, v in want.items() if v is not None}
                hit = next(
                    (r for r in rows if all(r[k] is not None and agrees(k, v, r[k]) for k, v in known.items())), None
                )
                if hit:
                    rows.remove(hit)
                fields["line_items"]["correct" if hit else "wrong"] += 1
                if not hit:
                    misses.append([name, "line_items", "wrong", want["description"], ""])
            fields["line_items"]["invented"] += len(rows)
        if isinstance(result, dict) and folder.name == "synthetic":
            severe = [f for group in result["findings"] for f in group if f[1] == "error"]
            if truth["planted"]:
                planted += 1
                kind, _, field = truth["planted"].partition("_")
                every = {(f[0], f[2]) for group in result["findings"] for f in group}
                wanted = {"number": "invoice_number", "date": "invoice_date", "customer": "customer_name", "tax": "tax"}
                caught += (
                    (kind, wanted.get(field)) in every
                    if kind == "missing"
                    else truth["planted"] in {c for c, _ in every}
                )
            else:
                clean += len(result["findings"])
                false_alarms += sum(any(f[1] == "error" for f in group) for group in result["findings"])
                alarms.update(f[0] for f in severe)
    readable = [n for n, t in labels.items() if t["readable"]]
    pages = sum(r["pages"] for r in done.values())
    times = sorted(r["seconds"] for r in done.values())
    tokens = sum((r["tokens"] for r in done.values()), Counter())
    total = sum((c for f, c in fields.items() if f != "line_items"), Counter())
    return {
        "dataset": folder.name, "documents": len(labels), "readable": len(readable),
        "pages": pages, "invoices": invoices,
        "success_rate": sum(n in done for n in readable) / len(readable),
        "failure_rate": 1 - sum(n in done for n in readable) / len(readable),
        "broken_files_refused": [refused, len(labels) - len(readable)],
        "field_accuracy": total["correct"] / total.total(), "invented": total["invented"], "extra_invoices": extra,
        "wrong_and_not_flagged": unnoticed,
        "fields": {f: dict(c) | {"accuracy": c["correct"] / max(1, c.total())} for f, c in fields.items()},
        "planted_faults_caught": [caught, planted], "false_alarms": [false_alarms, clean],
        "false_alarm_codes": dict(alarms),
        "seconds": {"wall": wall, "median": statistics.median(times), "p95": times[int(len(times) * 0.95)],
                    "read_per_page": sum(r["read_seconds"] for r in done.values()) / pages},
        "tokens": dict(tokens), "retried": dict(retried), "errors": errors, "misses": misses,
    }  # fmt: skip


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("dataset", choices=["synthetic", "real", "bangla"])
    parser.add_argument("--extractor", choices=["rules", "api", "claude-cli"], default="rules")
    parser.add_argument("--model", default=settings.llm_model)
    parser.add_argument("--only", default="", help="limit to file names with this prefix")
    args = parser.parse_args()
    settings.llm_model = args.model
    if args.extractor == "rules":
        settings.anthropic_api_key = settings.gemini_api_key = None
    if args.extractor == "claude-cli":
        from evals import claude_cli

        settings.anthropic_api_key, llm.ask = "unused", claude_cli.ask
    report = {"extractor": args.extractor, "model": None if args.extractor == "rules" else args.model}
    report |= measure(Path("evals/data") / args.dataset, args.only)
    name = "-".join(filter(None, [args.dataset, args.only, report["model"] or "rules"]))
    Path("evals/results").mkdir(exist_ok=True)
    Path(f"evals/results/{name}.json").write_text(json.dumps(report, indent=1, default=str))
    print(json.dumps({k: v for k, v in report.items() if k not in ("misses", "fields")}, indent=1, default=str))
    print({f: round(c["accuracy"], 3) for f, c in report["fields"].items()})
    print(*report["misses"][:25], sep="\n")
