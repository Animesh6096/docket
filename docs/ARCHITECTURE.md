# Architecture

> Every file becomes **pages**. Every page becomes **text with positions**. Everything after that is the same code.

Only [`readers.py`](../api/app/readers.py) knows what a PDF, a photo or a workbook is. Extraction, validation, search,
comparison and the review screen see pages.

## The system

```mermaid
flowchart LR
  B[Browser<br/>React] -->|session cookie| A[API<br/>FastAPI, also serves the web files]
  A -->|document + job<br/>in one transaction| P[(PostgreSQL<br/>data, queue, text index, vectors)]
  A -->|named by SHA-256| F[(Files)]
  P -->|jobs| W[Worker x N<br/>OCR and embeddings run here]
  F --> W
  W -->|page text, or a picture of a scan| L[Gemini or Claude]
  W -->|invoices, issues, history| P
```

Two processes and one database. There is no Redis, vector database, object store or web server to run, and no second
place where the state of a document could disagree with the first.

## A document's way through

```mermaid
flowchart LR
  O[open<br/>count pages] --> R1[read<br/>pages 1-10] & R2[read<br/>pages 11-20] & R3[read ...]
  R1 & R2 & R3 --> S[split<br/>where does each invoice start?]
  S --> E1[extract<br/>invoice 1] & E2[extract<br/>invoice 2] & E3[extract ...]
  E1 & E2 & E3 --> D[done]
```

| Step | Bound by | What happens |
|---|---|---|
| open | CPU | Count pages, create one row per page, queue one job per ten pages |
| read | CPU | Use the text layer if there is one, else OCR. Embed each page. Pages of one file can differ |
| split | network | The model sees the first and last lines of each page and marks where a new invoice starts |
| extract | network | One request per invoice. Values are parsed, located on the page and checked |

The last job of a step starts the next one with a conditional `UPDATE`, so exactly one job wins however many finish
together. OCR and AI jobs have separate queues, because one is limited by cores and the other by waiting.

**When something breaks**

| Failure | Effect |
|---|---|
| Broken, locked or empty file | Fails at once, with the reason |
| One unreadable page | That page is reported. The other 999 are processed |
| Model busy, network down | The job retries three times with growing pauses, then only that invoice is marked |
| Worker killed | Its jobs go to a live worker. Every step can run twice without harm |
| A file that kills workers | Given up after three attempts, so it cannot take the queue down |
| "Process again" | Repeats only what failed. Refused once people have reviewed the document, so no work is lost |

## Never inventing a value

This is the part of the brief that decides whether anyone can trust the output, so it does not rest on the prompt.

1. The model **copies** each value character by character with its page number, or returns null. It never calculates.
2. **Code** turns `1.234,50 €` into a number and a currency.
3. Code looks for the copied text **on that page**. Digits must match exactly. Not found means a person looks at it.
4. The position is stored. The review screen shows a cut-out of the ink beside the value, and marks it on the page.

For scans the model reads the picture and never sees the OCR text. That makes OCR an **independent second reader**: a
value both agree on is good, and a value only the model saw goes to review.

A PDF in Bangla is the exception: the model gets the picture and the text, because its text layer has exact digits and
broken spelling. There the check is against the digits stored in the file.

## Database

```mermaid
erDiagram
  documents ||--o{ pages : has
  documents ||--o{ sections : "is split into"
  documents ||--o{ invoices : contains
  documents ||--o{ issues : has
  documents ||--o{ events : "is recorded in"
  invoices ||--o{ issues : has
  users {
    int id PK
    text email UK
    text password_hash
    text role "admin, reviewer"
  }
  deletions {
    int id PK
    text document_name "all that is left of the document"
    int invoices
    text actor
    timestamptz created_at
  }
  documents {
    uuid id PK
    text name
    text kind "pdf, image, sheet, csv"
    text sha256 UK "same file, same document"
    int size
    text status "queued, reading, extracting, done, failed"
    text error
    int page_count
    timestamptz created_at
    timestamptz finished_at
  }
  pages {
    uuid document_id PK, FK
    int number PK
    text source "text, ocr, sheet, or null until read"
    text text
    jsonb spans "every piece of text with its box"
    float confidence
    text sheet
    text error
    halfvec embedding "HNSW index"
    tsvector search "generated, GIN index"
  }
  sections {
    uuid document_id PK, FK
    int first_page PK
    int last_page
    bool done
    text error
    jsonb usage "model and tokens"
  }
  invoices {
    int id PK
    uuid document_id FK
    int first_page
    int last_page
    text invoice_number
    date invoice_date
    text supplier_name
    text customer_name
    numeric subtotal "also discount, shipping, tax, total"
    text currency
    jsonb line_items
    jsonb evidence "printed text, page and box per value"
    bool needs_review
    timestamptz reviewed_at
    text number_key "generated: INV-001 equals inv 001"
  }
  issues {
    int id PK
    uuid document_id FK
    int invoice_id FK "null for a problem of the whole document"
    text code
    text severity "error goes to review, warning is shown"
    text field
    text message
  }
  events {
    int id PK
    uuid document_id FK
    int invoice_id
    text kind
    jsonb detail "old and new value of a correction"
    text actor
    timestamptz created_at
  }
```

The queue adds its own `procrastinate_*` tables. Money is `NUMERIC` from the page to the screen and never passes through
a float. The schema is created by [the migrations](../api/migrations/versions).

## Decisions

| Decision | Instead of | Because |
|---|---|---|
| Python for the API and the worker | NestJS and a Python service | OCR, spreadsheets and both AI SDKs are Python. One language, one set of types, one image |
| Queue inside PostgreSQL ([Procrastinate](https://procrastinate.readthedocs.io)) | Redis and BullMQ | Document and job commit together, so neither can exist without the other |
| pgvector | A vector database | Filters and similarity in one query over the same rows, nothing to keep in sync |
| Line items and evidence as JSONB | A table each | They are always read and replaced as a whole with their invoice |
| Tesseract beside RapidOCR, for Bangla only | One engine | RapidOCR is better on English but has no Bangla, and takes Bangla digits for Latin ones with full confidence |
| Local OCR and embeddings | A cloud OCR service | No fee per page and no second company that sees the documents |
| One request per invoice | One per page, or one per file | A page is too little for an invoice that runs on, and a file is too much to retry |
| Sheets with known columns read by code | Sending them to the model | Exact, instant and free |
| Two AI providers behind one function | A framework such as LangChain | [`llm.py`](../api/app/llm.py) is under 130 lines, and the rest of the code does not know which one is in use |
| React served by the API | Next.js | One landing page, and nothing behind the sign-in needs rendering on a server. One origin, so no CORS and no token in the browser |
| Polling | WebSockets | A status row is cheap to read, and there is no connection state to lose |

## Validation rules

| Rule | Result |
|---|---|
| Number, date, supplier, total or currency missing | Review |
| Customer, subtotal, tax or line items missing | Warning, because many receipts have none |
| A value is not printed on the page it was copied from | Review |
| A value cannot be read as a number or a date | Review |
| The page scanned too badly to trust (OCR confidence under 0.8) | Review |
| Quantity times price is not the line amount | Review |
| Lines do not add up to the subtotal, or to the total | Review |
| Subtotal, tax, shipping and discount do not make the total | Review |
| Same supplier and invoice number as an earlier document | Review. A ledger row is no copy of the PDF it lists |
| Date in the future, negative or zero amounts, unknown currency | Review |
| `$` with nothing on the page that says whose dollar | Review |
| `03/04/2024` with nothing in the document that settles the order | Warning |

Comparisons allow for rounding: half a cent per unit in a line, a cent per line in a sum.

## Growing

- **More documents:** `docker compose up -d --scale worker=4`. Workers share nothing but the database and the files.
- **More users:** the API keeps no state except the count of failed sign-ins, so replicas can sit behind a balancer.
- **First limit to appear:** OCR, at CPU speed. Then the model provider's rate limit, which is one setting
  (`AI_WORKERS`).
- **Millions of pages:** partition `pages` by date and move the files to object storage. Nothing else changes.
