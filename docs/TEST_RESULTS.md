# Test results

Last run on 29 December 2026, on an Apple M2 laptop. Repeat it with `make test` and `make e2e`.

| Suite | Passed | Failed | Time |
|---|---:|---:|---:|
| Backend, against a real PostgreSQL and the real queue | 150 | 0 | 4 min |
| Browser, the whole app in Chromium | 18 | 0 | 3 min |

The laptop was busy with other work. On 28 December, with nothing else running, each suite took a minute.

Also run by hand on 25 December 2026:

| Check | Result |
|---|---|
| 56 sample files through the running system with Gemini | 50 done, 6 broken ones refused, every invoice count right, 205 s on a free key |
| The same files through `docker compose`, no AI, 1.9 GB of memory, `OCR_WORKERS=1` | 50 done, 6 refused, 28 s. One bad scan gave no invoice, as the built-in rules cannot read it |
| 9 sample files through `docker compose` with Gemini | 8 done, the locked one refused, 13 s |
| 6 Bangladeshi files through `docker compose`, no AI | All done in 10 s, every total right, found by Bangla word and by number. One scan lost the first letter of its number |
| `docker compose up --build` in a fresh clone, built without any cache, no AI key, `OCR_WORKERS=1` (27 December) | Built in 79 s. 9 sample files: 7 done with 34 invoices, 2 broken ones refused, 71 s |
| Every step of the README without Docker, in a fresh clone | Works, all tests pass there too |
| All backend tests with the ordinary database role the README creates (29 December) | Failed at first: resetting the test database needed a superuser. Fixed, all 150 pass |
| The same, with four pages read at once | Failed: out of memory. Four scans were given up. The default is now two, and the README states the memory needed |
| Worker killed (`kill -9`) with 8 jobs running | No file lost, all finished in 65 s |
| A 1,000-page PDF, digital and scanned | See [the evaluation](EVALUATION.md#a-1000-page-pdf) |

The same suites pass on GitHub Actions. Not tested: the live Claude API (no key was available), and Docker with the default two
pages at once.

## Backend tests

**Document processing, OCR and spreadsheets** (`test_readers.py`, 26)

- Digital pdf keeps text and positions
- Long pdf reads every page and any range
- Ocr reads every image format (4 cases)
- Ocr reads poor scans
- Multi page tiff
- Ocr gives the same text from many threads
- Tilted rows stay together
- Bangla pages (a printed and a scanned one)
- Pieces of a word are joined but columns are not
- Spreadsheet formats (3 cases)
- Every sheet is read
- Csv with semicolons and old encoding
- Broken files say what is wrong (6 cases)
- Unsupported and disguised files
- Page image has the asked width

**Numbers, dates and positions on the page** (`test_values.py`, 33)

- Parse amount (17 cases)
- Parse date (12 cases)
- Date order comes from the whole document
- Us address
- Locate needs the exact digits
- Locate tells Bangla words apart

**AI extraction, both providers** (`test_extract.py`, 24)

- Values become numbers with their place on the page
- An invented value has no place
- Currency is only set when the page settles it
- A garbled currency sign needs the page to confirm it
- Scans are sent as images and text as text
- A Bangla page is sent as text and image
- Bangla invoice becomes plain numbers
- A page cannot close its own wrapper
- An answer that is too long is asked again in halves
- One page that is too long fails
- Split skips pages that are not invoices
- Rules read an invoice without any model
- A table heading is not the label of a total
- Rules read a shop receipt with few labels
- Rules read a paid web order
- Both providers behave the same (8 cases)
- The model name picks the key

**Validation and comparison** (`test_checks.py`, 17)

- A good invoice has no findings
- Each rule (12 cases)
- A blurred page sends its values to review
- Valid layouts are not flagged
- A corrected value needs no proof
- A misread number still finds its partner

**The whole pipeline, with failures** (`test_pipeline.py`, 13)

- Every file type from upload to invoice
- A bundle is split and covers are left out
- Broken files fail alone
- A second copy is flagged but a ledger row is not
- A deleted document leaves nothing behind
- Pdf against excel
- One bad page costs only itself and can be read again
- A failing model is retried then reported then recovered
- Running a step twice changes nothing
- Jobs of a crashed worker are picked up
- A document without invoices says so
- Bangladeshi files from upload to search and cross check
- Search by word meaning and filter

**API, sign-in, search, corrections** (`test_api.py`, 37)

- Everything but the door needs a session (18 cases)
- Wrong passwords are slowed down
- Signing out and forged cookies
- An admin adds and removes people
- A reviewer cannot manage people or delete
- An admin is always left
- Security headers and cookie flags
- Each file is judged on its own
- A file name cannot leave the folder
- A file that is too large is refused
- Correcting a value reruns the checks and is recorded
- Approving keeps the issues but ends the review
- Values that make no sense are refused (3 cases)
- Filters
- Export as Excel and CSV
- Page text and image
- The tokens of a document are added up
- A document cannot be reprocessed, compared or deleted while it runs

## Browser tests

- Introduces itself to visitors on every screen
- Signs in, and says when the password is wrong
- Uploads many files, refuses the broken one and shows progress to the end
- Filters documents by status and name
- Shows the fault, marks the value on the page, and accepts a correction
- Approves an invoice and then protects the work
- Asks before unsaved changes are dropped
- Compares a PDF bundle with an Excel ledger
- Finds invoices by meaning, by number and by filter
- Folds the filters and keeps every total on the screen of a phone
- Marks the cell a value came from
- Every page fits every screen and passes the accessibility rules
- Scrolls the list and leaves the bars and filters where they are
- Exports the invoices and deletes a document for good
- Shows what the model used for a document
- An admin adds a reviewer, who can work but not delete, and removes them again
- Says so when a document does not exist
- Signs out
