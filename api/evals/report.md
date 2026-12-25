# Evaluation

Every number here was measured by running the system. [`report.py`](../api/evals/report.py) writes this file from the raw
results in [`api/evals/results`](../api/evals/results), where every single miss is listed.

Machine: Apple M2 laptop, 8 GB memory, no GPU. Times include OCR and the wait for the model.

## Public invoices

Scanned invoices labelled by someone else: the test and validation parts of the
[Katana ML invoice set](https://huggingface.co/datasets/katanaml-org/invoices-donut-data-v1). Two of its 76 files have
no labels and are left out. The set has no currency label. It is the fairest test here, because nothing in the project
was made to fit its labels.

{{real}}

Every miss of Gemini on this set:

{{misses}}

Looking at the four pages, none is a misreading. `test-13` prints 157 929,37 and the label has a digit too many. The seller
label of `test-22` is a tax number. `validation-47` prints a net price of 2 800,00 and the label repeats the line
total. `test-10` prints symbols its font does not have, and the label guesses at them. The labels were left as they are
and the misses count.

## Synthetic files

Made by [`samples.py`](../api/evals/samples.py) to cover what the public set lacks: every file type, bundles, long
invoices, three number and date formats, scans that are tilted, blurred and noisy, broken files, and invoices with one
planted fault each. The labels are exact, but the layouts are simple, so read the accuracy as an upper bound.

{{synthetic}}

Every miss of Gemini on this set:

{{synthetic_misses}}

With either model, three good invoices went to review, for the same reasons. When Gemini's run was repeated through the
running system, they were two bad scans where OCR could not confirm what the model had read correctly, and the ledger
row whose total was altered on purpose, so stopping that one was right.

## A 1,000-page PDF

Uploaded to the running API and processed by one worker with the built-in rules, so this measures the system and not a
model provider's rate limit.

{{stress}}

The scanned file repeats 50 different pages, each photographed badly by code. Its time is OCR, which is bound by the
processor: more workers on more cores shorten it. The worker read four pages at once and used 1.4 GB of memory at the
highest of three samples. It now reads two at once, which took as long on 30 scans (24 s) and used less memory. This run also found a mistake: the file is larger than the first upload limit of 100 MB, which is now 500 MB.

## Search by meaning

{{search}}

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
