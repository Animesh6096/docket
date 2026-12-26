# Plan: Docket, an AI document intelligence system

Written before the build and left as it was. What was actually built, and why, is in [ARCHITECTURE.md](ARCHITECTURE.md).
Two points changed: the project did get a landing page, and pink instead of canary now marks what a person has to check.

## What the brief really asks for

Seven tasks and nine deliverables, plus three things that are easy to miss:

| Easy to miss | Where it is in the brief | How the plan covers it |
|---|---|---|
| PDFs of about 1,000 pages | Scenario | Pages are read in parallel chunks; a failed chunk retries alone; a bad page never sinks the document |
| PDF to PDF and PDF to Excel cross verification | Scenario, not in any task | A Compare endpoint and screen |
| "Without inventing values" | Task 2 | Every value must be found on the page it came from, or it is flagged |

## One idea that keeps the code small

> Every file becomes **pages**. Every page becomes **text with positions**. Everything after that is the same code.

A scanned photo, a digital PDF and an Excel sheet differ only inside one module (`readers.py`).
Extraction, validation, search, comparison and the review screen never ask what the file type was.

## Stack

| Layer | Choice | Suggested in the brief | Why |
|---|---|---|---|
| API and worker | Python 3.12, FastAPI | NestJS + Python OCR | OCR, spreadsheets and the LLM SDK are Python. One language removes a service boundary and a duplicate set of types |
| Database | PostgreSQL 17 | PostgreSQL or MongoDB | Money needs exact `NUMERIC`, duplicates need locks, records are relational |
| Vector search | `pgvector` in the same database | A vector database | Vectors and filters in one query, one backup, no sync job |
| Queue | Procrastinate (PostgreSQL) | Redis + BullMQ | A document row and its job commit in one transaction, so a job can never be lost between two systems |
| PDF | pypdfium2 | - | Fast, permissive licence (PyMuPDF is AGPL) |
| OCR | RapidOCR (PP-OCR models on ONNX) | Python OCR | `pip install` only, gives position and confidence per line, no GPU. Measured here: about 1 s per 300 dpi page on an M2 |
| Spreadsheets | calamine | pandas/openpyxl | One engine reads both XLSX and XLS |
| LLM | Claude API with structured outputs | An LLM API | Schema-valid JSON. Model is one setting, chosen by measured accuracy and cost. Gemini was added during the build |
| Embeddings | Local `jina-embeddings-v2-small-en` | - | 8,192-token input, so one page is one vector. No second vendor sees the documents |
| Web | React 19, Vite, Tailwind 4, TanStack Query | React/Next.js | A tool behind a login has nothing to render on a server. The API serves the built files: one origin, no CORS |

Result: **two processes and one database**, instead of five services.

## Architecture

```mermaid
flowchart LR
  U[Browser] -->|session cookie| A[FastAPI<br/>API + web files]
  A -->|document row + job<br/>one transaction| P[(PostgreSQL<br/>data, queue, text index, vectors)]
  A --> F[(File store<br/>named by SHA-256)]
  P --> W[Workers x N]
  F --> W
  W -->|page text or scan pictures| L[Claude or Gemini]
  W --> P
```

```mermaid
flowchart LR
  O[open<br/>check, count pages] --> R1[read pages 1-10] & R2[read pages 11-20] & R3[...]
  R1 & R2 & R3 --> S[split<br/>find where each invoice starts]
  S --> E1[extract] & E2[extract]
  E1 & E2 --> V[locate on page, validate] --> D[done or needs review]
```

## Never inventing values

1. The model copies each value **exactly as printed**, with its page number, or returns null.
2. Python, not the model, turns `1.234,50` into a number.
3. Python searches for the copied text on that page. Not found means the value is flagged.
4. The position it was found at is stored, so a reviewer sees the value highlighted on the page.
5. Document text is untrusted. The model has no tools, and its output can only be an invoice.

## Design direction

An invoice book is printed on carbonless paper: a **white** copy, a **canary** copy, a **pink** copy.
That is the colour system, and each colour has one meaning everywhere:

- White: checked, nothing to do.
- Canary: look at this. Also the highlighter on the page.
- Pink: does not add up, or could not be read.

Blue-black ink for text and actions. Funnel Display for words, IBM Plex Mono for figures so columns of money line up.
No marketing page. The effort goes into one screen: the page on the left, the fields on the right,
and a highlight that moves to the printed value when a field gets focus.

## Phases

| Phase | Work | Done when |
|---|---|---|
| 1. Read | Upload checks, PDF, OCR, spreadsheets, broken files | Every supported type yields pages with positions |
| 2. Understand | Split, extract, locate, normalise | Invoices come back as JSON with evidence |
| 3. Check | Validation rules, duplicates, comparison | Each rule has a failing and a passing test |
| 4. Serve | Queue, REST API, sign-in, search | A document goes from upload to searchable through the API |
| 5. Show | Documents, review, invoices, compare | Every Task 6 action works in a browser, by keyboard too |
| 6. Prove | Tests, labelled evaluation, 1,000-page run | Report holds measured numbers only |
| 7. Hand over | README, architecture, schema, walkthrough, AI disclosure | A stranger can run it from the README |

## Left out on purpose

Kubernetes, microservices, user roles, tenants, dark mode, a landing page, websockets.
None is asked for, and each would add code without improving a graded result.
