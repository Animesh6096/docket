import { Pause, Play } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
import { Link } from "wouter";
import type { Box } from "../api";
import { button, IssueNote, Logo, Tag } from "../ui";
import { Backdrop } from "./Backdrop";

/** The page's one motif: a ribbon from a stretch on the left to a stretch on the right. */
const ribbon = (a: number, b: number, c: number, d: number) => `M0 ${a}C50 ${a} 50 ${c} 100 ${c}V${d}C50 ${d} 50 ${b} 0 ${b}Z`;

/* A test invoice and what Docket read from it: values, places and message are copied from the running app. */
const CROP = 0.44; // the picture shows the top of the page
const VALUES: [name: string, value: string, box: Box][] = [
  ["Supplier", "Northwind Paper Co", [0.086, 0.0564, 0.3576, 0.0754]],
  ["Customer", "Delmar Construction", [0.0854, 0.1519, 0.2655, 0.1618]],
  ["Number", "F-82892", [0.7406, 0.134, 0.8009, 0.1428]],
  ["Date", "10 Nov 2025", [0.7409, 0.153, 0.8813, 0.1618]],
  ["Subtotal", "25,677.15 GBP", [0.8403, 0.349, 0.9148, 0.3593]],
  ["Tax", "5,135.43 GBP", [0.8496, 0.3692, 0.915, 0.3795]],
  ["Total", "30,902.58 GBP", [0.8403, 0.3894, 0.9149, 0.3996]],
];

/** The page beside its values. Each value is joined to its printed line, in turn or under the pointer. */
function Reader() {
  const [moving, setMoving] = useState(() => !matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [at, setAt] = useState(moving ? 0 : VALUES.length - 1);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!moving || held) return;
    const next = setTimeout(() => setAt((at + 1) % VALUES.length), 2200);
    return () => clearTimeout(next);
  }, [at, held, moving]);
  const pick = (n: number) => (setHeld(true), setAt(n));

  const [x0, y0, x1, y1] = VALUES[at]![2];
  const [top, bottom] = [(y0 / CROP) * 100 - 1, (y1 / CROP) * 100 + 1];
  const line = { top: `${top}%`, height: `${bottom - top}%` };
  const shape = ribbon(top, bottom, (at / VALUES.length) * 100, ((at + 1) / VALUES.length) * 100);
  return (
    <div className="overflow-hidden rounded-lg bg-white text-ink shadow-paper">
      <div className="flex items-center gap-3 border-b border-line bg-desk py-1 pr-1 pl-4">
        <p className="font-semibold">F-82892</p>
        <Tag tone="review">Needs review</Tag>
        <button
          type="button"
          aria-label={moving ? "Pause the movement" : "Play the movement"}
          onClick={() => setMoving(!moving)}
          className="ml-auto grid size-11 place-items-center rounded text-muted hover:bg-white hover:text-ink"
        >
          {moving ? <Pause size={18} aria-hidden /> : <Play size={18} aria-hidden />}
        </button>
      </div>
      <div className="lg:grid lg:grid-cols-[minmax(0,1.6fr)_7rem_minmax(0,1fr)]">
        {/* Phones show the page larger and slide it to the value. */}
        <div className="overflow-hidden border-line max-lg:border-b lg:border-r">
          <div
            className="relative w-[190%] transition-transform duration-500 max-sm:-translate-x-(--slide) sm:w-full"
            style={{ "--slide": `${Math.min(47.4, Math.max(0, (x0 + x1) * 50 - 26.3))}%` } as CSSProperties}
          >
            <img src="/sample-invoice.webp" alt="An invoice from Northwind Paper Co to Delmar Construction" width={1400} height={872} className="w-full" />
            <span aria-hidden className="absolute inset-x-0 bg-canary-soft mix-blend-multiply transition-all duration-500" style={line} />
            <span aria-hidden className="absolute bg-canary mix-blend-multiply transition-all duration-500" style={{ ...line, left: `${x0 * 100 - 1}%`, width: `${(x1 - x0) * 100 + 2}%` }} />
          </div>
        </div>
        <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="size-full fill-canary-soft max-lg:hidden">
          <path d={shape} style={{ d: `path("${shape}")` } as CSSProperties} className="transition-[d] duration-500" />
        </svg>
        <ul onMouseLeave={() => setHeld(false)} onBlur={() => setHeld(false)} className="grid grid-cols-2 gap-px bg-line lg:auto-rows-fr lg:grid-cols-1 lg:border-l lg:border-line">
          {VALUES.map(([name, value], n) => (
            <li key={name} className="max-lg:first:col-span-2">
              <button
                type="button"
                aria-pressed={n === at}
                onClick={() => pick(n)}
                onFocus={() => pick(n)}
                onMouseEnter={() => pick(n)}
                className={`size-full min-h-11 px-4 py-1.5 text-left transition-colors duration-300 lg:flex lg:items-center lg:justify-between lg:gap-3 lg:px-5 ${n === at ? "bg-canary-soft" : "bg-white"}`}
              >
                <span className="block text-muted max-lg:text-sm">{name}</span> <span className="block font-medium">{value}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="border-t border-line p-3">
        <IssueNote issue={{ code: "", field: "total", severity: "error", message: "Subtotal, tax and charges come to 30812.58, not 30902.58." }} />
      </div>
    </div>
  );
}

/* Eight test invoices in one PDF, and the ledger they belong to. The ledger lacks the first and has one more. */
type Row = [number: string, total: string];
const PDF: Row[] = [
  ["SI-59004", "393,086.57"],
  ["SI-97130", "35,802.55"],
  ["SI-61014", "458,970.46"],
  ["F-95604", "495,468.59"],
  ["INV-58003", "35,904.68"],
  ["SI-11506", "20,349.54"],
  ["INV-94714", "364,698.79"],
  ["F-22884", "65,333.23"],
];
const LEDGER: Row[] = [["SI-97130", "35,902.55"], ...PDF.slice(2), ["INV-34110", "14,612.40"]];

const List = ({ name, rows, other }: { name: string; rows: Row[]; other: Row[] }) => (
  <div>
    <h3 className="pb-3 font-medium">{name}</h3>
    <ul className="shadow-panel">
      {rows.map(([number, total]) => {
        const twin = other.find(([same]) => same === number);
        return (
          <li key={number} className={`flex h-14 flex-col justify-center border-b border-white px-3 sm:h-12 sm:flex-row sm:items-center sm:justify-between sm:px-4 ${!twin ? "bg-canary" : twin[1] === total ? "bg-green-soft" : "bg-pink"}`}>
            <span className="font-medium">{number}</span> <span className="font-mono">{total}</span>
          </li>
        );
      })}
    </ul>
  </div>
);

const Spreadsheet = () => (
  <div role="img" aria-label="An Excel ledger, one invoice in each row" className="grid grid-cols-[1.6rem_1fr_1fr] gap-px bg-line text-sm leading-8 lg:max-xl:text-xs lg:max-xl:leading-6">
    {["", "A", "B"].map((letter) => <span key={letter} className="bg-desk text-center text-muted">{letter}</span>)}
    {([["Invoice No", "Total"], ...LEDGER] as Row[]).map(([number, total], n) => [
      <span key={n} className="bg-desk text-center text-muted">{n + 1}</span>,
      <span key={number} className={`truncate bg-white px-2 ${n ? "" : "font-semibold"}`}>{number}</span>,
      <span key={`${number} total`} className={`truncate bg-white px-2 ${n ? "text-right font-mono" : "font-semibold"}`}>{n ? total.replace(",", "") : total}</span>,
    ])}
  </div>
);

const files = [
  { kind: "PDFs", about: "One file can hold many invoices, and one invoice many pages.", sheet: <img src="/sample-pdf.webp" alt="A long invoice as a clean PDF" loading="lazy" className="w-full" /> },
  { kind: "Rough scans", about: "Grey, noisy and crooked pages are read too.", sheet: <img src="/sample-scan.webp" alt="A blurred and noisy scan of an invoice" loading="lazy" className="w-full" /> },
  { kind: "Bangla challans", about: "Mushak 6.3 forms and cash memos, with Bangla digits.", sheet: <img src="/sample-challan.webp" alt="A scanned VAT challan in Bangla" loading="lazy" className="w-full" /> },
  { kind: "Spreadsheets", about: "Excel and CSV. Each row becomes an invoice.", sheet: <Spreadsheet /> },
];

const papers = [
  ["bg-white", "White", "No check failed. Nobody has to open it."],
  ["bg-canary", "Canary", "Passed with a note, such as a date that reads two ways."],
  ["bg-pink", "Pink", "The sums disagree, a page is hard to read, or the invoice came in twice."],
];

const measured = [
  ["99.6%", "of these values right"],
  ["98.2%", "right on 62 Bangladeshi test invoices"],
  ["6 of 6", "planted faults caught"],
];

/* One dot for each value of the public test: 74 invoices, two to a column, seven values each. */
const WRONG = [6 * 14 + 13, 11 * 14 + 2]; // the total of test-13 and the supplier of test-22
const dots = (wrong: boolean) =>
  Array.from({ length: 518 }, (_, n) => (WRONG.includes(n) === wrong ? `M${Math.floor(n / 14) + 0.5} ${(n % 14) + 0.5}h0` : "")).join("");

const wide = "mx-auto w-full max-w-[84rem] px-5 lg:px-10";
const screen = `${wide} grid content-center gap-12 py-20 lg:min-h-[min(100dvh,50rem)] lg:gap-16`;
const title = "text-4xl leading-[1.08] font-semibold tracking-tight lg:text-5xl";
const lead = "mt-5 max-w-prose text-lg";
const api = (
  <a href="/api/docs" className="flex min-h-11 items-center underline decoration-white/40 underline-offset-4 hover:decoration-white">
    API reference
  </a>
);

export function Landing({ signedIn }: { signedIn: boolean }) {
  const enter = (text: string, look: "bright" | "primary" = "bright", className = "") => (
    <Link href={signedIn ? "/documents" : "/login"} className={button(look, className)}>
      {signedIn ? "Open documents" : text}
    </Link>
  );
  return (
    <>
      <header className="absolute inset-x-0 top-0 z-10 text-white">
        <div className={`${wide} flex items-center gap-6 py-3`}>
          <Logo className="mr-auto" />
          <div className="max-[22rem]:hidden">{api}</div>
          {enter("Sign in")}
        </div>
      </header>
      <main id="main">
        <div className="lit relative isolate overflow-hidden text-white [--lamp:78%_10rem]">
          <Backdrop papers={false} />
          <section className={`${wide} pt-28 pb-16 lg:pt-30`}>
            <div className="mb-10 grid items-end gap-6 lg:mb-12 lg:grid-cols-[1.5fr_1fr] lg:gap-16">
              <h1 className="text-[2.6rem] leading-[1.04] font-semibold tracking-[-0.03em] sm:text-6xl xl:text-7xl">
                Docket reads your invoices. <span className="text-canary">Then it checks the sums.</span>
              </h1>
              <div>
                <p className="text-lg text-white/85">
                  For accounts teams with PDFs, scans, photos and spreadsheets in English or Bangla. Only invoices that fail a check wait for a person.
                </p>
                {enter("Sign in to upload", "bright", "mt-6 px-6 text-lg lg:min-h-12")}
              </div>
            </div>
            <Reader />
          </section>
        </div>

        <div className="bg-white">
          <section className={screen}>
            <h2 className={`${title} max-w-[44rem]`}>PDFs, scans, challans and ledgers in one list</h2>
            <ul className="grid border-t border-l border-line sm:grid-cols-2 lg:grid-cols-4">
              {files.map(({ kind, about, sheet }) => (
                <li key={kind} className="group flex flex-col border-r border-b border-line">
                  <div className="p-5 lg:p-6">
                    <h3 className="text-xl font-semibold">{kind}</h3>
                    <p className="mt-1 text-muted">{about}</p>
                  </div>
                  <div className="mt-auto h-44 overflow-hidden bg-desk sm:aspect-square sm:h-auto px-5 pt-5 lg:px-6">
                    <div className="bg-white shadow-paper transition-transform duration-300 group-hover:-translate-y-2">{sheet}</div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="bg-pink">
          <section className={`${screen} lg:grid-cols-[1fr_1.25fr]`}>
            <div>
              <h2 className={title}>The total is added up again</h2>
              <p className={lead}>This invoice asks for 90.00 more than its own subtotal and tax. Docket marks it pink, and a person decides.</p>
              <ul className="mt-10 max-w-prose divide-y divide-ink/25 border-y border-ink/25">
                {papers.map(([paper, name, means]) => (
                  <li key={name} className="grid grid-cols-[1.5rem_4.5rem_1fr] items-baseline gap-3 py-3">
                    <span aria-hidden className={`h-5 self-center border border-ink ${paper}`} />
                    <span className="font-semibold">{name}</span>
                    <span>{means}</span>
                  </li>
                ))}
              </ul>
            </div>
            <dl className="self-center [&_dd]:font-mono [&_dd]:text-[clamp(1.75rem,8vw,4.5rem)] [&_dd]:leading-[1.25] [&_dd]:tracking-tighter [&_div]:flex [&_div]:items-baseline [&_div]:justify-between [&_dt]:text-lg">
              <div><dt>Subtotal</dt><dd>25,677.15</dd></div>
              <div><dt>Tax</dt><dd>+ 5,135.43</dd></div>
              <div className="border-t-2 border-ink"><dt>Added up</dt><dd>30,812.58</dd></div>
              <div><dt>Printed</dt><dd>30,902.58</dd></div>
              <div className="border-t-2 border-b-6 border-ink [border-bottom-style:double] font-semibold"><dt>Too much</dt><dd>90.00</dd></div>
            </dl>
          </section>
        </div>

        <div className="bg-white">
          <section className={screen}>
            <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
              <div>
                <h2 className={title}>Bangla digits, kept as numbers</h2>
                <p className={`${lead} text-muted`}>
                  VAT challans, cash memos and registers. Amounts show lakh commas, and search finds them whether you type in Bangla or in English.
                </p>
              </div>
              <div className="relative overflow-hidden border border-line shadow-panel">
                <img src="/sample-memo.webp" alt="A cash memo in Bangla from Sonali Stationery" loading="lazy" width={1400} height={872} className="w-full" />
                <span aria-hidden className="absolute top-[86.5%] left-[79%] h-[6.5%] w-[16%] bg-canary mix-blend-multiply" />
              </div>
            </div>
            <div role="img" aria-label="২,৩১,০৬৬ is read as 2,31,066" className="flex border border-line text-center text-[clamp(2rem,8.5vw,7rem)] leading-none font-semibold">
              {[..."২,৩১,০৬৬"].map((digit, n) => (
                <span key={n} className={`flex flex-col ${digit === "," ? "w-[4%]" : "flex-1 not-first:border-l not-first:border-ink/15"}`}>
                  <span className="bg-canary pt-[0.3em] pb-[0.15em]">{digit}</span>
                  <span className="py-[0.2em]">{"2,31,066"[n]}</span>
                </span>
              ))}
            </div>
          </section>
        </div>

        <div className="bg-desk">
          <section className={`${screen} lg:grid-cols-[1fr_1.7fr] lg:items-center`}>
            <div>
              <h2 className={title}>A PDF against the ledger</h2>
              <p className={`${lead} text-muted`}>
                Pick any two documents. Invoices are paired by number, then by supplier, date and total. Here one total was typed wrong.
              </p>
              <p className="mt-8 flex flex-wrap gap-2">
                <Tag tone="good">6 match</Tag>
                <Tag tone="review">1 differs by 100.00</Tag>
                <Tag tone="look">2 without a pair</Tag>
              </p>
            </div>
            <div className="grid grid-cols-[1fr_2.5rem_1fr] items-end sm:grid-cols-[1fr_7rem_1fr]">
              <List name="PDF" rows={PDF} other={LEDGER} />
              <svg aria-hidden viewBox="0 0 100 8" preserveAspectRatio="none" className="h-112 w-full sm:h-96">
                {PDF.slice(1).map(([number], n) => <path key={number} d={ribbon(n + 1, n + 1.98, n, n + 0.98)} className={n ? "fill-green-soft" : "fill-pink"} />)}
              </svg>
              <List name="Ledger" rows={LEDGER} other={PDF} />
            </div>
          </section>
        </div>

        <div className="lit text-white [--lamp:70%_30%]">
          <section className={`${screen} lg:grid-cols-[1fr_1.4fr] lg:items-center`}>
            <div>
              <h2 className={title}>518 values read, 2 marked wrong</h2>
              <p className={`${lead} text-white/85`}>
                Each dot is a value from 74 public scanned invoices. The two pink ones are mistakes in the labels: the page itself says what Docket read.
              </p>
            </div>
            <svg role="img" aria-label="518 dots, two of them pink" viewBox="0 0 37 14" className="w-full fill-none stroke-[0.62] [stroke-linecap:round]">
              <path d={dots(false)} className="stroke-white/75" />
              <path d={dots(true)} className="stroke-pink stroke-[0.95]" />
            </svg>
            <dl className="grid gap-8 sm:grid-cols-3 lg:col-span-2">
              {measured.map(([figure, about]) => (
                <div key={about} className="flex flex-col-reverse justify-end border-t border-white/30 pt-4">
                  <dt className="mt-1 text-white/85">{about}</dt>
                  <dd className="text-5xl font-semibold tracking-tight">{figure}</dd>
                </div>
              ))}
            </dl>
            <p className="max-w-prose text-white/85 lg:col-span-2">
              Read with Gemini 3.5 Flash-Lite. The Bangladeshi set was made for this project, so real files will score lower.
            </p>
          </section>
        </div>

        <div className="bg-canary">
          <section className={`${wide} flex flex-wrap items-center justify-between gap-8 py-20 lg:py-28`}>
            <h2 className={title}>Upload an invoice and see it checked</h2>
            {enter("Upload an invoice", "primary", "px-6 text-lg lg:min-h-12")}
          </section>
        </div>
      </main>
      <footer className="bg-ink text-white/85">
        <div className={`${wide} flex flex-wrap items-center gap-x-6 gap-y-2 py-6`}>
          <Logo />
          <p className="mr-auto">The invoices shown are test files with made-up companies.</p>
          {api}
        </div>
      </footer>
    </>
  );
}
