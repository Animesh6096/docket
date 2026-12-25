# Evaluation

Every number here was measured by running the system. [`report.py`](../api/evals/report.py) writes this file from the raw
results in [`api/evals/results`](../api/evals/results), where every single miss is listed.

Machine: Apple M2 laptop, 8 GB memory, no GPU. Times include OCR and the wait for the model. Gemini and the rules were
measured with the final code, while the app and other work ran on the same laptop, so their times are longer than on a
quiet one. Claude was measured earlier, before the last changes to the reader and the prompt, so it is a comparison and
not a result of the final code.

## Public invoices

Scanned invoices labelled by someone else: the test and validation parts of the
[Katana ML invoice set](https://huggingface.co/datasets/katanaml-org/invoices-donut-data-v1). Two of its 76 files have
no labels and are left out. The set has no currency label. It is the fairest test here, because nothing in the project
was made to fit its labels.

74 files, 74 readable pages, 74 labelled invoices.

|  | Gemini 3.5 Flash-Lite | Claude Haiku 5.5 | Built-in rules, no AI |
| --- | ---: | ---: | ---: |
| **Fields correct** | **99.6%** | **99.6%** | **71.0%** |
| Line items correct | 98.7% | 98.7% | 0.0% |
| Values invented where none is printed | 0 | 0 | 0 |
| Success rate (readable files processed) | 100% | 100% | 100% |
| Failure rate | 0% | 0% | 0% |
| Files that needed a retry | 0 | 0 | 0 |
| Time per document, median | 14.6 s | 8.7 s | 14.7 s |
| Time per document, 95th percentile | 27.9 s | 10.7 s | 51.5 s |
| Whole set, four documents at a time | 288 s | 162 s | 330 s |
| Model cost per 1,000 pages | $1.94 | not measured | $0 |

Field by field:

|  | Gemini 3.5 Flash-Lite | Claude Haiku 5.5 | Built-in rules, no AI |
| --- | ---: | ---: | ---: |
| Invoice number | 100% | 100% | 100% |
| Invoice date | 100% | 100% | 100% |
| Supplier name | 98.6% | 98.6% | 97.3% |
| Customer name | 100% | 100% | 100% |
| Subtotal | 100% | 100% | 0.0% |
| Tax | 100% | 100% | 100% |
| Total | 98.6% | 98.6% | 0.0% |

Every miss of Gemini on this set:

| File | Field | Label | Extracted |
| --- | ---: | ---: | ---: |
| `test-10.jpg` | line items | PlayStation 5 Console Disc Version PREORDER"00OO | no line matches |
| `test-13.jpg` | total | 1579929.37 | 157929.37 |
| `test-22.jpg` | supplier name | 907-77-8965 | George, Casey and Harris |
| `validation-47.jpg` | line items | YILONG 5'x7.5' Handknotted Silk Carpet Whirlwind Home Decor Classic Rug 0807 | no line matches |

Looking at the four pages, none is a misreading. `test-13` prints 157 929,37 and the label has a digit too many. The seller
label of `test-22` is a tax number. `validation-47` prints a net price of 2 800,00 and the label repeats the line
total. `test-10` prints symbols its font does not have, and the label guesses at them. The labels were left as they are
and the misses count.

## Synthetic files

Made by [`samples.py`](../api/evals/samples.py) to cover what the public set lacks: every file type, bundles, long
invoices, three number and date formats, scans that are tilted, blurred and noisy, broken files, and invoices with one
planted fault each. The labels are exact, but the layouts are simple, so read the accuracy as an upper bound.

56 files, 85 readable pages, 144 labelled invoices.

|  | Gemini 3.5 Flash-Lite | Claude Haiku 5.5 | Built-in rules, no AI |
| --- | ---: | ---: | ---: |
| **Fields correct** | **100%** | **100%** | **97.2%** |
| Line items correct | 100% | 100% | 94.3% |
| Values invented where none is printed | 0 | 0 | 0 |
| Success rate (readable files processed) | 100% | 100% | 100% |
| Failure rate | 0% | 0% | 0% |
| Files that needed a retry | 7 | 0 | 0 |
| Broken files refused with a reason | 6 of 6 | 6 of 6 | 6 of 6 |
| Planted faults caught | 6 of 6 | 6 of 6 | 6 of 6 |
| Good invoices sent to review anyway | 3 of 138 | 3 of 138 | 7 of 137 |
| Time per document, median | 5.9 s | 4.6 s | 0.1 s |
| Time per document, 95th percentile | 76.3 s | 23.1 s | 19.5 s |
| Whole set, four documents at a time | 303 s | 107 s | 58 s |
| Model cost per 1,000 pages | $2.05 | not measured | $0 |

Field by field:

|  | Gemini 3.5 Flash-Lite | Claude Haiku 5.5 | Built-in rules, no AI |
| --- | ---: | ---: | ---: |
| Invoice number | 100% | 100% | 97.9% |
| Invoice date | 100% | 100% | 98.6% |
| Supplier name | 100% | 100% | 99.3% |
| Customer name | 100% | 100% | 97.2% |
| Subtotal | 100% | 100% | 94.4% |
| Tax | 100% | 100% | 95.8% |
| Total | 100% | 100% | 95.1% |
| Currency | 100% | 100% | 99.3% |

Every miss of Gemini on this set:

None.

With either model, three good invoices went to review, for the same reasons. When Gemini's run was repeated through the
running system, they were two bad scans where OCR could not confirm what the model had read correctly, and the ledger
row whose total was altered on purpose, so stopping that one was right.

## Bangladeshi invoices

Made by [`bangla.py`](../api/evals/bangla.py) and drawn by a real browser, because Bangla letters join and change order:
VAT challans (Mushak 6.3) and cash memos in Bangla with Bangla digits, the same challan with English digits, and English
invoices in taka. Amounts use lakh commas (১২,৩৪,৫৬৭.০০). Each is there as a digital PDF and as a scan, one scan in four a
bad one, plus registers in Excel and CSV with Bangla headings. No public labelled set of Bangla invoices was found, so
these layouts are simple and the accuracy is an upper bound here too.

35 files, 35 readable pages, 62 labelled invoices.

|  | Gemini 3.5 Flash-Lite | Claude Haiku 5.5 | Built-in rules, no AI |
| --- | ---: | ---: | ---: |
| **Fields correct** | **98.2%** | **99.4%** | **94.6%** |
| Line items correct | 74.4% | 96.6% | 66.4% |
| Values invented where none is printed | 0 | 0 | 0 |
| Fields wrong or missing, with nobody asked to look | 0 | 0 | 5 |
| Success rate (readable files processed) | 100% | 100% | 100% |
| Failure rate | 0% | 0% | 0% |
| Files that needed a retry | 0 | 0 | 0 |
| Time per document, median | 10.6 s | 14.1 s | 12.3 s |
| Time per document, 95th percentile | 19.7 s | 24.4 s | 22.6 s |
| Whole set, four documents at a time | 97 s | 120 s | 96 s |
| Model cost per 1,000 pages | $1.49 | not measured | $0 |

Field by field:

|  | Gemini 3.5 Flash-Lite | Claude Haiku 5.5 | Built-in rules, no AI |
| --- | ---: | ---: | ---: |
| Invoice number | 96.8% | 96.8% | 88.7% |
| Invoice date | 100% | 100% | 95.2% |
| Supplier name | 100% | 100% | 96.8% |
| Customer name | 98.4% | 100% | 93.5% |
| Subtotal | 100% | 98.4% | 95.2% |
| Tax | 95.2% | 100% | 95.2% |
| Total | 95.2% | 100% | 95.2% |
| Currency | 100% | 100% | 96.8% |

The same files before the system knew Bangla. Gemini 3.5 Flash-Lite: 71.6% of fields and 44.1% of line items correct. Built-in rules, no AI: 10.3% of fields and 0.0% of line items correct.

Gemini Flash-Lite reads Bangla digits in a picture less well than Latin ones: most of its misses are single digits in
scans. Every invoice with a wrong field was stopped for review, by the arithmetic or by the second reader. The rules have no
second reader: five wrong or missing fields passed unnoticed, most of them in a bad scan where OCR lost the decimal
points of every amount, so that the sums still agreed. Use a model for scans.

A model does not answer the same way twice. An earlier run of Gemini with the same code got 98.0% of fields right, and
returned one subtotal that a bad scan of a cash memo does not print. The table shows the latest run.

The English files were read again after Bangla was added: the accuracy of the rules and the text of every digital page and
sheet stayed the same, and scans took about 4% longer.

## A 1,000-page PDF

Uploaded to the running API and processed by one worker with the built-in rules, so this measures the system and not a
model provider's rate limit.

| One PDF through the running system | All scans | Digital |
| --- | ---: | ---: |
| Pages | 1,000 | 1,000 |
| File size | 359.2 MB | 1.6 MB |
| Upload answered after | 2.9 s | under 0.1 s |
| Every page read after | 970 s | 51 s |
| **Finished after** | **977 s** | **57 s** |
| Pages per second | 1.0 | 17.6 |
| Invoices found | 1000 of 1000 | 604 of 604 |
| Number and total both right | 1000 | 604 |
| Pages or invoices that failed | 0 | 0 |

The scanned file repeats 50 different pages, each photographed badly by code. Its time is OCR, which is bound by the
processor: more workers on more cores shorten it. The worker read four pages at once and used 1.4 GB of memory at the
highest of three samples. It now reads two at once, which took as long on 30 scans (24 s) and used less memory. This run also found a mistake: the file is larger than the first upload limit of 100 MB, which is now 500 MB.

## Search by meaning

10 queries made of words printed on no page, such as “caffeine drink ingredients” for coffee beans. **76.1%** of the first five results hold the right goods. Picking pages at random would give 39.5%. 4 of 5 off-topic queries, such as “pizza recipe”, correctly return nothing.

## How things are counted

- **Correct** means equal after parsing: the same number to the cent, the same date, the same code. Names may differ by
  one or two characters, as OCR would cause. A line item is correct only if every labelled part of it is.
- **Invented** means a value was returned where the label says none is printed.
- **Nobody asked to look** counts wrong or missing fields of invoices that no check sent to review. Line items are not
  in this count.
- **Success rate** is the share of readable files that finished without an error, whatever their accuracy.
- Gemini was called through the product's own code, on a free-tier key. The provider throttled it, and those waits are
  in its times. A file that fails for such a reason is tried up to three more times, as the product's queue does.
  Before the evaluation did this, 7 of 50 synthetic and 5 of 74 public files failed in one pass, all with the
  provider's “quota” or “high demand” error and none from a misreading. Expect the same without a paid key.
- Claude was called through the Claude Code command line with the same prompts, schema and pictures, which adds start-up
  time to each request. Compare their accuracy, not their speed.

## Repeat it

```bash
cd api
uv run python -m evals.samples                                  # synthetic files
uv run python -m evals.real                                     # download the public set
uv run python -m evals.bangla                                   # Bangladeshi files
uv run python -m evals.run real --extractor api --model gemini-3.5-flash-lite
uv run python -m evals.run synthetic --extractor rules
uv run python -m evals.stress 1000                              # needs the app running
uv run python -m evals.report
```
