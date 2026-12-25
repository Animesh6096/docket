"""Write docs/EVALUATION.md from the files in evals/results. Every number in the report comes from a run."""

import json
from pathlib import Path

RESULTS = Path("evals/results")
NAMES = {
    "gemini-3.5-flash-lite": "Gemini 3.5 Flash-Lite",
    "claude-haiku-5-5": "Claude Haiku 5.5",
    "rules": "Built-in rules, no AI",
}
PRICES = {"gemini-3.5-flash-lite": (0.30, 2.50)}  # USD per million tokens in and out, paid tier, December 2026
FIELDS = ("invoice_number", "invoice_date", "supplier_name", "customer_name", "subtotal", "tax", "total", "currency")


def percent(value: float) -> str:
    return "100%" if value == 1 else f"{min(value * 100, 99.9):.1f}%"


def brief(seconds: float) -> str:
    return f"{seconds:.1f} s" if seconds >= 0.1 else "under 0.1 s"


def table(head: list[str], rows: list[list]) -> str:
    lines = [head, ["---"] + ["---:"] * (len(head) - 1), *rows]
    return "\n".join("| " + " | ".join(map(str, line)) + " |" for line in lines) + "\n"


def dataset(name: str) -> str:
    runs = {m: json.loads((RESULTS / f"{name}-{m}.json").read_text()) for m in NAMES}
    head = ["", *(NAMES[m] for m in runs)]
    planted = any(r["planted_faults_caught"][1] for r in runs.values())
    broken = any(r["broken_files_refused"][1] for r in runs.values())

    def line(title: str, show) -> list:
        return [title, *(show(r) for r in runs.values())]

    def cost(run: dict) -> str:
        if not run["model"]:
            return "$0"
        if run["model"] not in PRICES:
            return "not measured"
        read, write = PRICES[run["model"]]
        spent = (run["tokens"]["input_tokens"] * read + run["tokens"]["output_tokens"] * write) / 1e6
        return f"${1000 * spent / run['pages']:.2f}"

    rows = [
        line("**Fields correct**", lambda r: f"**{percent(r['field_accuracy'])}**"),
        line("Line items correct", lambda r: percent(r["fields"]["line_items"]["accuracy"])),
        line("Values invented where none is printed", lambda r: r["invented"]),
        line("Success rate (readable files processed)", lambda r: percent(r["success_rate"])),
        line("Failure rate", lambda r: "0%" if not r["failure_rate"] else percent(r["failure_rate"])),
    ]
    rows.append(line("Files that needed a retry", lambda r: len(r.get("retried", {}))))
    if all("wrong_and_not_flagged" in r for r in runs.values()):
        title = "Fields wrong or missing, with nobody asked to look"
        rows.insert(3, line(title, lambda r: r["wrong_and_not_flagged"]))
    if broken:
        rows.append(line("Broken files refused with a reason", lambda r: "{} of {}".format(*r["broken_files_refused"])))
    if planted:
        rows.append(line("Planted faults caught", lambda r: "{} of {}".format(*r["planted_faults_caught"])))
        rows.append(line("Good invoices sent to review anyway", lambda r: "{} of {}".format(*r["false_alarms"])))
    rows += [
        line("Time per document, median", lambda r: brief(r["seconds"]["median"])),
        line("Time per document, 95th percentile", lambda r: f"{r['seconds']['p95']:.1f} s"),
        line("Whole set, four documents at a time", lambda r: f"{r['seconds']['wall']:.0f} s"),
        line("Model cost per 1,000 pages", cost),
    ]
    fields = [
        line(field.replace("_", " ").capitalize(), lambda r, f=field: percent(r["fields"][f]["accuracy"]))
        for field in FIELDS
        if sum(v for k, v in next(iter(runs.values()))["fields"][field].items() if k != "accuracy")
    ]
    size = next(iter(runs.values()))
    count = f"{size['documents']} files, {size['pages']} readable pages, {size['invoices']} labelled invoices.\n\n"
    return count + table(head, rows) + "\nField by field:\n\n" + table(head, fields)


def stress() -> str:
    runs = [json.loads(p.read_text()) for p in sorted(RESULTS.glob("stress-*.json"))]
    return table(
        ["One PDF through the running system", *("All scans" if r["scanned"] else "Digital" for r in runs)],
        [
            ["Pages", *(f"{r['pages']:,}" for r in runs)],
            ["File size", *(f"{r['megabytes']} MB" for r in runs)],
            ["Upload answered after", *(brief(r["accepted_after"]) for r in runs)],
            ["Every page read after", *(f"{r['read_after']:.0f} s" for r in runs)],
            ["**Finished after**", *(f"**{r['seconds']:.0f} s**" for r in runs)],
            ["Pages per second", *(f"{r['pages_per_second']:.1f}" for r in runs)],
            ["Invoices found", *(f"{r['invoices_found']} of {r['invoices_expected']}" for r in runs)],
            ["Number and total both right", *(r["number_and_total_right"] for r in runs)],
            ["Pages or invoices that failed", *(r["problems"] for r in runs)],
        ],
    )


def misses(name: str, model: str) -> str:
    found = json.loads((RESULTS / f"{name}-{model}.json").read_text())["misses"]
    rows = [[f"`{n}`", f.replace("_", " "), want, got or "no line matches"] for n, f, _, want, got in found]
    return table(["File", "Field", "Label", "Extracted"], rows) if rows else "None.\n"


def before() -> str:
    """The same Bangladeshi files with the code as it was before it knew Bangla."""
    parts = []
    for model in ("gemini-3.5-flash-lite", "rules"):
        run = json.loads((RESULTS / f"bangla-before-{model}.json").read_text())
        fields, lines = percent(run["field_accuracy"]), percent(run["fields"]["line_items"]["accuracy"])
        parts.append(f"{NAMES[model]}: {fields} of fields and {lines} of line items correct.")
    return f"The same files before the system knew Bangla. {' '.join(parts)}\n"


def search() -> str:
    found = json.loads((RESULTS / "search.json").read_text())
    quiet = sum(not hits for hits in found["off_topic_hits"].values())
    return (
        f"{len(found['queries'])} queries made of words printed on no page, such as “caffeine drink ingredients” "
        f"for coffee beans. **{percent(found['precision'])}** of the first five results hold the right goods. Picking "
        f"pages at random would give {percent(found['chance'])}. {quiet} of {len(found['off_topic_hits'])} "
        "off-topic queries, such as “pizza recipe”, correctly return nothing.\n"
    )


if __name__ == "__main__":
    text = (Path(__file__).parent / "report.md").read_text()
    parts = {
        "synthetic": dataset("synthetic"),
        "real": dataset("real"),
        "bangla": dataset("bangla"),
        "bangla_before": before(),
        "misses": misses("real", "gemini-3.5-flash-lite"),
        "synthetic_misses": misses("synthetic", "gemini-3.5-flash-lite"),
        "stress": stress(),
        "search": search(),
    }
    for name, part in parts.items():
        text = text.replace(f"{{{{{name}}}}}\n", part)
    Path("../docs/EVALUATION.md").write_text(text)
