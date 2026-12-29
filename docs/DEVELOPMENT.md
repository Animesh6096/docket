# How it was built, and how to change it

For the next person who opens this code. [ARCHITECTURE.md](ARCHITECTURE.md) says how the system works and why each part
was chosen. This page holds what the code cannot show: the order of the work, what went wrong on the way, and where to
start when something has to change.

## The order of the work

| Step | What was done | It counted as done when |
|---|---|---|
| 1. Read | Upload checks, PDF, OCR, spreadsheets, broken files | Every file type gave pages with positions |
| 2. Understand | Split, extract, locate, parse | Invoices came back as JSON with their place on the page |
| 3. Check | Validation rules, duplicates, comparison | Each rule had a case that fails and a case that passes |
| 4. Serve | Queue, REST API, sign-in, search | A file went from upload to search result through the API |
| 5. Show | Documents, review, invoices, compare | Every action worked in a real browser and by keyboard |
| 6. Prove | Tests, labelled evaluation, a 1,000-page run | The report held measured numbers only |
| 7. Extend | Bangla, a landing page, a redesign of the lists and dialogs | The English results had not become worse |

Four things turned out differently from the first plan:

- **Bangla** was not in the brief. It was added afterwards, for invoices from Bangladesh.
- **Gemini** came next to Claude, so that the system could be measured with a key that was at hand.
- **A landing page** was first left out as unnecessary, then added.
- **Pink instead of yellow** marks what a person has to check. Yellow is now only the highlighter on the page.

## What went wrong, and what it taught

Most of these were found by running the system on real files, not by reading the code.

| What happened | Cause | Fix | Guarded by |
|---|---|---|---|
| Four bad scans at once ran out of memory in Docker | Each needs up to 0.8 GB while it is read | Two at once by default. It took as long on 30 scans | `OCR_WORKERS`, memory stated in the README |
| A scanned 1,000-page file was refused | It was 359 MB and the limit was 100 MB | Limit of 500 MB | The [1,000-page run](EVALUATION.md#a-1000-page-pdf) |
| A file uploaded twice was processed twice | The number of inserted rows was used to tell new from known | The insert returns the new id, or nothing | `test_api.py` |
| Invoices of one bundle came out in a random order | They finish in any order, and the order was the row id | Sorted by first page | `test_pipeline.py` |
| Words of some PDFs fell apart into letters | The file places every letter separately | Pieces are joined, and a printed space widens the gap that is allowed | `test_readers.py` |
| A paid invoice had a total of 0 | "Total due 0" was taken for the total | Zero is never accepted as a total by the rules, and the prompt names the case | `test_extract.py` |
| An answer cut short by Claude was never retried with fewer pages | The SDK raises an error on the broken JSON before the stop reason can be read | That error now means "too long", as it did for Gemini | `test_extract.py`, both providers |
| The review screen went blank at the second spreadsheet cell | An effect returned the result of `scrollIntoView`, and React took it for a clean-up function | The effect returns nothing | Browser test "marks the cell a value came from" |
| Updates did not show until the cache was cleared | Pages were sent without a caching rule | `no-cache` on everything but page pictures | Browser test "introduces itself to visitors" |
| The landing page froze for seconds without a graphics chip | One trial drawing on the processor | The kind of chip is asked for first, and a still picture is shown instead | The browser tests run on such a machine in GitHub Actions |
| Menus broke the security policy | The component library writes `<style>` elements | It is told not to. The styles are in our own CSS | Every browser test fails on a console error |
| The tests failed for everyone who followed the README without Docker | Emptying the test database also dropped the vector extension, and only a superuser may add it again. Docker and GitHub Actions use one | The tests have a schema of their own and leave the extension alone | All tests, run as the role the README creates |
| The search box jumped sideways on a tablet | The number of invoices arrived late and pushed a button to the next line | The number is left out at that width | Browser test "leaves the bars and filters where they are" |

What the evaluation changed in the way documents are read is in [AI_DISCLOSURE.md](AI_DISCLOSURE.md#what-measuring-changed).

## Where things are

| To find | Look in |
|---|---|
| How a file type becomes pages | `api/app/readers.py` |
| Spreadsheets with known columns | `api/app/tables.py` |
| The steps of a document, retries, crashes | `api/app/tasks.py` |
| Splitting a file into invoices, reading them, finding values on the page | `api/app/extract.py` |
| The only code that talks to a model, and the prompts | `api/app/llm.py`, `api/app/prompts` |
| Reading without a model | `api/app/offline.py` |
| Amounts, dates, currencies, Bangla digits | `api/app/values.py` |
| Validation rules | `api/app/checks.py` |
| Cross-checking two documents | `api/app/compare.py` |
| The Excel and CSV files | `api/app/export.py` |
| Search and filters | `api/app/search.py` |
| Routes, and what they accept and return | `api/app/main.py`, `api/app/responses.py` |
| Screens | `web/src/pages` |
| Shared parts: buttons and panels, and everything that opens above a page | `web/src/ui.tsx`, `web/src/popups.tsx` |
| Colours, fonts and shadows | `web/src/index.css` |

## How to change it

**Add a validation rule.** Yield a code, a severity, the field and a message from `check()` in `checks.py`. An `error`
sends the invoice to review, a `warning` is only shown. The interface shows the message as it is, so nothing changes
there. Add a case to `test_checks.py`.

**Add a field**, such as supplementary duty. This one touches many places:

1. `schema.py` (`Draft`, and `AMOUNTS` or `FIELDS`) and a line in `prompts/extract.md`
2. `models.py`, and a migration written by hand: `cd api && uv run alembic revision -m "Add duty"`. Not with
   `--autogenerate`: it does not know the tables of the job queue and proposes to drop them
3. `responses.py` (`InvoiceOut` and `InvoiceChange`), then `make types`
4. `offline.py` and `tables.py` for the label and the column heading, `compare.py` if it should be cross-checked
5. `web/src/pages/Editor.tsx` to show and correct it
6. `evals/samples.py` and the field lists in `evals/run.py` and `evals/report.py`, or its accuracy is never measured

**Add a file type.** Teach `sniff()` its first bytes and give `read_pages()` a way to turn it into pages. Extraction,
checks, search and comparison need no change. Add it to the list of accepted files in `Documents.tsx`.

**Add a model provider.** Write a client and a request function in `llm.py`, and add its key to `llm_key` in
`config.py`. Add its answers to `CASES` in `test_extract.py`, which holds both
providers to the same behaviour: a good answer, one that is cut short, and a refusal.

**Change a prompt or a model.** Run the evaluation before and after, with the commands at the end of
[EVALUATION.md](EVALUATION.md#repeat-it). A better answer on one invoice is no proof: a change that helps one layout often
harms another, and only the labelled files show it.

**Change the API.** Run `make types`. It rewrites `web/openapi.json` and the interface's types, and `npm run check` then
points at every screen that no longer fits.

**Before every push:** `make test` and `make e2e`. GitHub Actions runs the same. The two use one database, so run them one
after the other.

## Before real use

The system is complete for the brief. A company that puts real invoices into it should first add:

| Missing | Why it matters |
|---|---|
| Backups of the database **and** the file volume | One without the other is of little use |
| HTTPS in front of the API, with `HTTPS_ONLY=true` | The session cookie must not travel in the clear |
| A rule for how long files are kept | People delete by hand today |
| A way to change a password | The admin who adds somebody knows their password |
| A paid model key | A free Gemini key is throttled, and Google may use what is sent with it |
| Alerts for failed documents and a growing queue | Today a person has to look at the Documents screen |
| A view of the cost | A document shows the tokens its extraction took. Splitting the file and failed tries are not counted, and nothing adds up a month or shows a price |
