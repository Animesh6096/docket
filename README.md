# Docket

Upload invoices in any format, get checked data out. Docket reads PDFs, scans, photos and spreadsheets, extracts every
invoice with an AI model, **proves where on the page each value was printed**, checks the arithmetic, and hands only the
doubtful ones to a person.

![The landing page: a till prints invoices in white, yellow and pink copies, with one wrong total marked](docs/images/landing.png)

![Reviewing an invoice: each value sits beside a cut-out of the ink it was read from](docs/images/review.png)

| | |
|---|---|
| **Reads** | PDF (digital, scanned, mixed, 1,000+ pages, many invoices in one file), JPG, PNG, TIFF, XLSX, XLS, CSV |
| **Extracts** | Number, date, supplier, customer, subtotal, discount, shipping, tax, total, currency, line items |
| **Languages** | English and Bangla: ১২,৩৪,৫৬৭/-, ৳ and Tk, Bangla months, Mushak 6.3 challans, cash memos |
| **Checks** | Missing values, values not on the page, line and total arithmetic, duplicates, dates, currency, poor scans |
| **Compares** | Any two documents: PDF with PDF, PDF with Excel |
| **Finds** | By field, by word and by meaning, in one query |
| **Exports** | The invoices that match the filters, to Excel with their line items, or to CSV |

Measured, not estimated ([how](docs/EVALUATION.md)):

| | |
|---|---|
| 74 public scanned invoices, labelled by someone else | **99.6%** of fields correct with Gemini 3.5 Flash-Lite, no value invented |
| 35 Bangladeshi files, drawn by code | **98.2%** of fields correct, every invoice with a wrong field stopped for review |
| Invoices with one planted fault each | 6 of 6 caught |
| One PDF of 1,000 pages, one worker on a laptop, built-in rules | 57 s digital, 16 minutes scanned, no page lost |

Built with Python 3.12 and FastAPI, PostgreSQL 17 with pgvector for data, search **and** the job queue, RapidOCR and
Tesseract, Gemini or Claude, and React 19. That is two processes and one database.

## Documents

- [The brief, point by point](docs/REQUIREMENTS.md)
- [Architecture and database schema](docs/ARCHITECTURE.md)
- [Evaluation: accuracy, speed, failures](docs/EVALUATION.md)
- [Test results](docs/TEST_RESULTS.md)
- [How it was built, what went wrong, and how to change it](docs/DEVELOPMENT.md)
- [Use of AI, prompts included](docs/AI_DISCLOSURE.md)

## Run it

### With Docker

```bash
cp .env.example .env
```

Fill in `SECRET_KEY`, `POSTGRES_PASSWORD` and `ADMIN_PASSWORD` in `.env`. A model key is optional: without one the
built-in rules do the reading. Then:

```bash
docker compose up --build
```

Open <http://localhost:8000> and sign in with the `ADMIN_EMAIL` and `ADMIN_PASSWORD` you chose.
The API documentation is at <http://localhost:8000/api/docs>.

- **Memory:** give Docker at least 3 GB. With less, set `OCR_WORKERS=1` in `.env`: poor scans need up to 0.8 GB each
  while they are read.
- **Ports:** 8000 and 5432 must be free, on this computer only. Another PostgreSQL on 5432 has to be stopped first, or
  the port changed in `compose.yaml`.
- **Your data** is in two Docker volumes and survives `docker compose down`. Adding `-v` deletes it.

### Without Docker

You need [uv](https://docs.astral.sh/uv/), Node 24 and PostgreSQL 17 with
[pgvector](https://github.com/pgvector/pgvector). Create the role and both databases as a superuser. The second one is
only for the tests:

```bash
psql -d postgres -c "CREATE ROLE docintel LOGIN PASSWORD 'choose-one'"
for db in docintel docintel_test; do createdb -O docintel $db && psql -d $db -c "CREATE EXTENSION vector"; done
```

Copy `.env.example` to `.env`, fill it in, and put that password in `DATABASE_URL`. Then:

```bash
make setup
make dev                # http://localhost:5173
```

### Choosing the model

| `LLM_MODEL` | Key it uses |
|---|---|
| `gemini-…`, such as `gemini-3.5-flash-lite` | `GEMINI_API_KEY` |
| `claude-…`, such as `claude-opus-5-6` | `ANTHROPIC_API_KEY` |
| `rules` | None. Built-in pattern matching, good enough to try the app offline |

The top bar shows which one is reading. Spreadsheets with recognisable columns never go to a model at all.

### Settings

Read from `.env`. The first three have no default. The [complete list](api/app/config.py) is in the code.

| Name | Default | Meaning |
|---|---|---|
| `SECRET_KEY` | | Signs the session cookie. At least 32 characters |
| `ADMIN_PASSWORD` | | For the first account, at least 12 characters. Used once: a later change here does nothing |
| `POSTGRES_PASSWORD` | | For the database in Docker |
| `ADMIN_EMAIL` | `admin@example.com` in `.env.example` | The first account |
| `LLM_MODEL` | `claude-opus-5-6` | See above |
| `OCR_WORKERS` | 2 | Pages one worker reads at once |
| `AI_WORKERS` | 12 | Requests to the model one worker keeps open at once. Lower it if the provider refuses some |
| `MAX_FILE_MB`, `MAX_PAGES` | 500, 5000 | The largest upload that is accepted |
| `HTTPS_ONLY` | false | Set to true behind TLS |

### Files to try

```bash
cd api && uv run python -m evals.samples    # writes 56 labelled files to evals/data/synthetic
```

Upload them all. Then compare `bundle-0.pdf` with `ledger.xlsx`: five invoices match, two differ, and each side has one
the other lacks.

```bash
uv run python -m evals.bangla               # 35 Bangladeshi files in evals/data/bangla, after make setup
```

## Test it

```bash
make test               # lint, types, backend tests
make e2e                # the whole app in a real browser, with accessibility rules at four screen widths
make eval               # accuracy on the labelled files
make types              # rewrite the interface's types after a change to the API
```

The backend tests run against a real PostgreSQL and the real queue, in the separate database `docintel_test`. Only the
language model is replaced. The same suites run on every push through [GitHub Actions](.github/workflows/test.yml).

## API

Every route needs the session cookie from `POST /api/login`, except login, logout and health.

| Route | What it does |
|---|---|
| `POST /api/documents` | Upload any number of files. Answers `202` at once, with a result per file |
| `GET /api/documents` | List with status and progress. Filter by `status`, `name` and `needs_review` |
| `GET /api/documents/{id}` | Progress, problems and full history |
| `POST /api/documents/{id}/reprocess` | Retry what failed, or start over if nothing did |
| `DELETE /api/documents/{id}` | Delete the file and all that was read from it, for good. Not while it is processed |
| `GET /api/documents/{id}/pages/{n}` and `/image` | Text with positions, and the page as a picture |
| `GET /api/invoices` | Structured results. Filter by supplier, number, date, total, currency, review state |
| `GET /api/invoices/export?format=` | Every invoice that matches the same filters, as `xlsx` or `csv` |
| `GET /api/invoices/{id}` | One invoice, with the place each value was printed and what the checks found |
| `PATCH /api/invoices/{id}` | Correct values or approve. All checks run again |
| `GET /api/search?q=` | Keyword and semantic search, with the same filters |
| `GET /api/compare?left=&right=` | Cross-check two documents |

## Security

- Passwords are hashed with Argon2. Sessions are signed, HTTP-only, same-site cookies that last 12 hours. Ten failed
  sign-ins from one address lock it out for five minutes.
- Uploads are identified by content, not by name, limited in size and pages, stored under their hash, and never served
  back as files. Zip bombs and oversized images are refused.
- Document text is untrusted. The model gets no tools, its answer can only be an invoice, and every value has to be
  found on the page by code.
- The interface loads nothing from other origins and a Content-Security-Policy enforces it. The one exception is the
  API documentation page, whose viewer comes from a public CDN.
- Set `HTTPS_ONLY=true` behind TLS, so the cookie is never sent in the clear.

**What leaves your network.** OCR and embeddings run locally. Invoice pages go to the model provider you choose:

- **Gemini:** Google uses content sent with a **free-tier** key to improve its products, and does not do so on the paid
  tier ([pricing page](https://aistudio.google.com/docs/pricing)). Do not process real invoices with a free key.
- **Claude Opus 5.6** needs 30-day data retention. Organisations with zero data retention should choose another model.
- **`rules`** sends nothing.

## Known limits

- One role: everyone who signs in can do everything. The first account comes from `.env`; there is no screen to add more.
- A deleted document leaves no trace, not even a note of who deleted it. That and what else to add before real use is
  listed in [DEVELOPMENT.md](docs/DEVELOPMENT.md#before-real-use).
- Failed sign-ins are counted per API process, so several API replicas each keep their own count.
- Files live on a disk that the API and the workers share. Workers on several machines need a network volume.
- The embedding model is English. Keyword search works in any language, and Bangla searches use only that.
- A Bangla PDF is read from its picture, because such files store letter shapes and not spelling. Digits still come from
  the file. That costs as much time as a scan.
- Bangla digits on bad scans are misread more often than Latin ones, by OCR and by small models. See the
  [evaluation](docs/EVALUATION.md#bangladeshi-invoices).
- A page is read once: after a model upgrade, documents people have already corrected are not processed again.
