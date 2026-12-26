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

- [The brief, point by point](docs/REQUIREMENTS.md)
- [Architecture and database schema](docs/ARCHITECTURE.md)
- [Evaluation: accuracy, speed, failures](docs/EVALUATION.md)
- [Test results](docs/TEST_RESULTS.md)
- [Use of AI, prompts included](docs/AI_DISCLOSURE.md)
- [Walkthrough video, under two minutes, narrated](docs/walkthrough.mp4)
- [The plan it was built from](docs/PLAN.md)

## Run it

With Docker:

```bash
cp .env.example .env    # then fill in the empty values
docker compose up --build
```

Open <http://localhost:8000> and sign in with the `ADMIN_EMAIL` and `ADMIN_PASSWORD` you chose.
The API documentation is at <http://localhost:8000/api/docs>. Give Docker at least 3 GB of memory. With less, set
`OCR_WORKERS=1` in `.env`: poor scans need up to 0.8 GB each while they are read.

Without Docker you need [uv](https://docs.astral.sh/uv/), Node 24 and PostgreSQL 17 with
[pgvector](https://github.com/pgvector/pgvector). Create the role and both databases as a superuser. The second one is
only for the tests:

```bash
psql -d postgres -c "CREATE ROLE docintel LOGIN PASSWORD 'choose-one'"
for db in docintel docintel_test; do createdb -O docintel $db && psql -d $db -c "CREATE EXTENSION vector"; done
```

Put that password in `DATABASE_URL` in `.env`, then:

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
```

The backend tests run against a real PostgreSQL and the real queue, in the separate database `docintel_test`. Only the language model is replaced. The same suites run on every push
through [GitHub Actions](.github/workflows/test.yml).

## API

Every route needs the session cookie from `POST /api/login`, except login, logout and health.

| Route | What it does |
|---|---|
| `POST /api/documents` | Upload any number of files. Answers `202` at once, with a result per file |
| `GET /api/documents` | List with status and progress. Filter by `status` and `name` |
| `GET /api/documents/{id}` | Progress, problems and full history |
| `POST /api/documents/{id}/reprocess` | Retry what failed, or start over if nothing did |
| `GET /api/documents/{id}/pages/{n}` and `/image` | Text with positions, and the page as a picture |
| `GET /api/invoices` | Structured results. Filter by supplier, number, date, total, currency, review state |
| `PATCH /api/invoices/{id}` | Correct values or approve. All checks run again |
| `GET /api/search?q=` | Keyword and semantic search, with the same filters |
| `GET /api/compare?left=&right=` | Cross-check two documents |

## Security

- Passwords are hashed with Argon2. Sessions are signed, HTTP-only, same-site cookies. Ten failed sign-ins from one
  address lock it out for five minutes.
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
- Failed sign-ins are counted per API process, so several API replicas each keep their own count.
- Files live on a disk that the API and the workers share. Workers on several machines need a network volume.
- The embedding model is English. Keyword search works in any language, and Bangla searches use only that.
- A Bangla PDF is read from its picture, because such files store letter shapes and not spelling. Digits still come from
  the file. That costs as much time as a scan.
- Bangla digits on bad scans are misread more often than Latin ones, by OCR and by small models. See the
  [evaluation](docs/EVALUATION.md#bangladeshi-invoices).
- A page is read once: after a model upgrade, documents people have already corrected are not processed again.
