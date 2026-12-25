# Evaluation

Every number here was measured by running the system. [`report.py`](../api/evals/report.py) writes this file from the raw
results in [`api/evals/results`](../api/evals/results), where every single miss is listed.

Machine: Apple M2 laptop, 8 GB memory, no GPU. Times include OCR and the wait for the model.

## Public invoices

Scanned invoices labelled by someone else: the test and validation parts of the
[Katana ML invoice set](https://huggingface.co/datasets/katanaml-org/invoices-donut-data-v1). Two of its 76 files have
no labels and are left out. The set has no currency label. It is the fairest test here, because nothing in the project
was made to fit its labels.

74 files, 74 readable pages, 74 labelled invoices.

|  | Gemini 3.5 Flash-Lite | Claude Haiku 5.5 | Built-in rules, no AI |
| --- | ---: | ---: | ---: |
| **Fields correct** | **99.6%** | **99.6%** | **71.2%** |
| Line items correct | 98.7% | 98.7% | 0.0% |
| Values invented where none is printed | 0 | 0 | 0 |
| Success rate (readable files processed) | 100% | 100% | 100% |
| Failure rate | 0% | 0% | 0% |
| Files that needed a retry | 0 | 0 | 0 |
| Time per document, median | 7.0 s | 8.7 s | 4.7 s |
| Time per document, 95th percentile | 39.3 s | 10.7 s | 5.9 s |
| Whole set, four documents at a time | 224 s | 162 s | 88 s |
| Model cost per 1,000 pages | $1.98 | not measured | $0 |

Field by field:

|  | Gemini 3.5 Flash-Lite | Claude Haiku 5.5 | Built-in rules, no AI |
| --- | ---: | ---: | ---: |
| Invoice number | 100% | 100% | 100% |
| Invoice date | 100% | 100% | 100% |
| Supplier name | 98.6% | 98.6% | 98.6% |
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
| Files that needed a retry | 9 | 0 | 0 |
| Broken files refused with a reason | 6 of 6 | 6 of 6 | 6 of 6 |
| Planted faults caught | 6 of 6 | 6 of 6 | 6 of 6 |
| Good invoices sent to review anyway | 3 of 138 | 3 of 138 | 7 of 137 |
| Time per document, median | 3.8 s | 4.6 s | under 0.1 s |
| Time per document, 95th percentile | 71.7 s | 23.1 s | 3.8 s |
| Whole set, four documents at a time | 342 s | 107 s | 16 s |
| Model cost per 1,000 pages | $2.11 | not measured | $0 |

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
uv run python -m evals.run real --extractor api --model gemini-3.5-flash-lite
uv run python -m evals.run synthetic --extractor rules
uv run python -m evals.stress 1000                              # needs the app running
uv run python -m evals.report
```
