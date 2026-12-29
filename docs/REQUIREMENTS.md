# The brief, point by point

Where each requirement of the assessment is met and what shows it. File names lead to the code, test names to
[the test results](TEST_RESULTS.md).

## Tasks

| Asked for | Where | Shown by |
|---|---|---|
| **1. Processing.** Several PDF, JPG, PNG, TIFF, XLSX, XLS and CSV files at once | `main.py`, `readers.py` | Every file type from upload to invoice |
| Text from digital PDFs, OCR for scans, spreadsheets parsed | `readers.py`, `tables.py` | `test_readers.py` |
| Multi-page PDFs, about 1,000 pages | `tasks.py`: ten pages per job, in parallel | [1,000-page run](EVALUATION.md#a-1000-page-pdf) |
| Several sheets, poor images, corrupted files | `readers.py` | Every sheet is read, OCR reads poor scans, broken files say what is wrong |
| **2. Extraction.** All nine named fields as structured JSON | `extract.py`, `schema.py` | Accuracy per field in the [evaluation](EVALUATION.md) |
| Missing or uncertain values, never invented | `extract.py`: each value must be found on its page | An invented value has no place; 0 invented in the published runs, 1 in a repeat of the Bangladeshi set |
| **3. Validation.** Missing fields, wrong numbers, duplicates, totals that disagree | `checks.py` | Each rule; 6 of 6 planted faults caught |
| Flag for manual review | `Invoice.needs_review`, the Workspace screen | A corrected value needs no proof |
| **4. API.** Upload, status, results, search, corrections, reprocessing | `main.py`, documentation at `/api/docs` | `test_api.py` |
| Background processing | `tasks.py`, a queue in PostgreSQL | Jobs of a crashed worker are picked up |
| **5. Database.** Metadata, text, results, errors, history | `documents`, `pages`, `invoices`, `issues`, `events` | [Schema](ARCHITECTURE.md) |
| Keyword filters and semantic search | `search.py` | Search by word, meaning and filter |
| **6. Interface.** Upload, progress, inspect, errors, correct, search | `web/src/pages` | 18 browser tests |
| **7. Tests** of processing, OCR, sheets, AI, validation, API and failures | `api/tests`, `web/e2e` | [Test results](TEST_RESULTS.md) |
| Evaluation on labelled data: accuracy, time, success and failure rate | `api/evals` | [Evaluation](EVALUATION.md) |
| **Scenario.** PDF with PDF, PDF with Excel cross-checks | `compare.py`, the Compare screen | PDF against Excel |

## Deliverables

| Deliverable | Where |
|---|---|
| 1. Git repository | This one |
| 2. README and setup | [README](../README.md) |
| 3. Architecture diagram and database schema | [ARCHITECTURE.md](ARCHITECTURE.md) |
| 4. Backend API and frontend | `docker compose up --build` |
| 5. PDF, image, Excel and CSV pipelines | `readers.py`, `tables.py` |
| 6. Automated tests and results | [TEST_RESULTS.md](TEST_RESULTS.md) |
| 7. Evaluation with measured metrics | [EVALUATION.md](EVALUATION.md) |
| 8. Recorded walkthrough | Submitted separately, to keep the repository small |
| 9. AI prompts and disclosure | [AI_DISCLOSURE.md](AI_DISCLOSURE.md) |

Performance, scale, reliability and security: [the 1,000-page run](EVALUATION.md#a-1000-page-pdf),
[Growing](ARCHITECTURE.md#growing), the failure tests, and [Security](../README.md#security).

## Bangladesh, added after the brief

![A cash memo in Bangla, read without a model: each value sits beside the ink it came from](images/bangla.png)

| Need | How |
|---|---|
| Bangla text, printed or scanned | A second OCR engine that knows Bangla reads the page when the first one is in doubt |
| Bangla digits, months, lakh commas, `/-` after an amount | `values.py` turns them into plain numbers and dates and keeps the printed form as proof |
| ৳, Tk, টাকা | Currency BDT, shown as 12,34,567.00 |
| VAT challan (Mushak 6.3), cash memo, registers with Bangla headings | Labels and headings in `offline.py` and `tables.py`, a note in the prompt |
| Search | Bangla words, and a number typed in either kind of digit finds both |

## What is not covered

- **Supplementary duty** on a Mushak 6.3 has no field of its own. The totals of such an invoice do not add up without it,
  so it goes to review.
- **Search by meaning** works in English only. Bangla is found by word.
- **Old Bijoy fonts** store Latin signs instead of Bangla letters. Such pages are recognised and read from their picture,
  but no real file was at hand to test it with.
- **Dates in the Bangla calendar** (১৪৩২) are not converted. They are sent to review.
- **Handwriting** was not tested in any language.
- **Passwords:** nobody can change one. An admin removes the account and adds it again.
