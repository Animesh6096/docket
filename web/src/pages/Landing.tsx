import { Pause, Play } from "lucide-react";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "wouter";
import type { Box } from "../api";
import { button, IssueNote, Logo, Paper, Tag } from "../ui";
import { Backdrop } from "./Backdrop";

type Value = [name: string, value: string, box: Box];

/* Two test invoices and what Docket read from them: values, places and message are copied from the running app. */
const CROP = 0.44; // the pictures show the top of each page
const INVOICE: Value[] = [
  ["Supplier", "Northwind Paper Co", [0.086, 0.0564, 0.3576, 0.0754]],
  ["Customer", "Delmar Construction", [0.0854, 0.1519, 0.2655, 0.1618]],
  ["Number", "F-82892", [0.7406, 0.134, 0.8009, 0.1428]],
  ["Date", "10 Nov 2025", [0.7409, 0.153, 0.8813, 0.1618]],
  ["Subtotal", "25,677.15 GBP", [0.8403, 0.349, 0.9148, 0.3593]],
  ["Tax", "5,135.43 GBP", [0.8496, 0.3692, 0.915, 0.3795]],
  ["Total", "30,902.58 GBP", [0.8403, 0.3894, 0.9149, 0.3996]],
];
const MEMO: Value[] = [
  ["Supplier", "সোনালী স্টেশনারি", [0.0455, 0.0353, 0.3239, 0.0721]],
  ["Customer", "আলোকিত বিদ্যালয়", [0.16, 0.2525, 0.2983, 0.2707]],
  ["Number", "5556", [0.136, 0.1865, 0.1747, 0.2001]],
  ["Date", "5 Mar 2025", [0.1038, 0.2167, 0.2038, 0.2364]],
  ["Total", "2,31,066.00 BDT", [0.804, 0.3856, 0.9411, 0.4047]],
];

/** A page beside its values. The mark goes round them, and follows the pointer or the keyboard while they are here. */
function Specimen({ moving, picture, alt, values, className = "", children }: { moving: boolean; picture: string; alt: string; values: Value[]; className?: string; children?: ReactNode }) {
  const [at, setAt] = useState(moving ? 0 : values.length - 1);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!moving || held) return;
    const next = setTimeout(() => setAt((at + 1) % values.length), 1600);
    return () => clearTimeout(next);
  }, [at, held, moving, values]);
  const pick = (n: number) => (setHeld(true), setAt(n));
  const [x0, y0, x1, y1] = values[at]![2];
  // The cut-out: the same picture, moved so that only the value shows.
  const [left, top, w, h] = [x0 - 0.012, y0 / CROP - 0.005, x1 - x0 + 0.024, (y1 - y0) / CROP + 0.01];
  return (
    <Paper className={`sm:max-lg:px-8 ${className}`}>
      <div className="relative bg-white shadow-paper transform-3d">
        <span aria-hidden className="pointer-events-none absolute inset-0 bg-linear-115 max-sm:hidden from-transparent from-40% to-ink/12" />
        <div className="transform-3d max-sm:overflow-hidden">
          {/* Phones show the page larger and slide it to the value. */}
          <div
            className="relative w-[190%] transition-transform duration-300 transform-3d max-sm:-translate-x-(--slide) sm:w-full"
            style={{ "--slide": `${Math.min(47.4, Math.max(0, (x0 + x1) * 50 - 26.3))}%` } as CSSProperties}
          >
            <img src={picture} alt={alt} width={1400} height={872} className="w-full" />
            <span aria-hidden className="absolute inset-0 overflow-hidden">
              <span className="block size-full -translate-y-full animate-[scan_5s_ease-in-out_infinite] border-b-2 border-canary bg-linear-to-t from-canary/40 to-transparent to-30%" />
            </span>
            <span
              aria-hidden
              className="absolute scale-120 rounded-xs bg-canary bg-blend-multiply shadow-paper outline outline-ink/50 transition-all duration-300 sm:translate-y-0.5 sm:translate-z-6"
              style={{
                left: `${left * 100}%`,
                top: `${top * 100}%`,
                width: `${w * 100}%`,
                height: `${h * 100}%`,
                backgroundImage: `url(${picture})`,
                backgroundSize: `${100 / w}% ${100 / h}%`,
                backgroundPosition: `${(left / (1 - w)) * 100}% ${(top / (1 - h)) * 100}%`,
              }}
            />
          </div>
        </div>
        <div className="bg-white shadow-paper sm:-mx-5 sm:translate-z-8 sm:translate-y-4">
          <ul onMouseLeave={() => setHeld(false)} onBlur={() => setHeld(false)} className="flex flex-wrap gap-px bg-line max-sm:border-t max-sm:border-line">
            {values.map(([name, value], n) => (
              <li key={name} className="grow basis-[40%] sm:basis-[30%]">
                <button
                  type="button"
                  aria-pressed={n === at}
                  onClick={() => pick(n)}
                  onFocus={() => pick(n)}
                  onMouseEnter={() => pick(n)}
                  className={`h-full w-full px-3 py-2 text-left transition-colors ${n === at ? "bg-canary-soft" : "bg-white"}`}
                >
                  <span className="block text-sm text-muted">{name}</span>
                  <span className="block truncate font-medium">{value}</span>
                </button>
              </li>
            ))}
          </ul>
          {children}
        </div>
      </div>
    </Paper>
  );
}

/* The first rows of the test ledger. */
const LEDGER = [
  ["Invoice No", "Supplier", "Total"],
  ["SI-97130", "Halden Tools Ltd", "35902.55"],
  ["SI-61014", "Osterberg Metall", "458970.46"],
  ["F-95604", "Northwind Paper", "495468.59"],
  ["INV-58003", "Tidemark Logistics", "35904.68"],
  ["SI-11506", "Osterberg Metall", "20349.54"],
  ["INV-94714", "Marlow & Finch", "364698.79"],
  ["F-22884", "Tidemark Logistics", "65333.23"],
];
const Ledger = () => (
  <div role="img" aria-label="An Excel ledger, one invoice in each row" className="grid size-full grid-cols-[1.4rem_1fr_1fr] content-start sm:grid-cols-[1.4rem_minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1.2fr)] gap-px bg-line text-[0.6rem] leading-7 sm:text-[0.7rem]">
    {["", "A", "B", "C"].map((letter) => <span key={letter} className={`bg-desk text-center text-muted ${letter === "B" ? "max-sm:hidden" : ""}`}>{letter}</span>)}
    {Array.from({ length: 16 }, (_, row) => [
      <span key={row} className="bg-desk text-center text-muted">{row + 1}</span>,
      ...[0, 1, 2].map((cell) => (
        <span key={`${row} ${cell}`} className={`h-7 truncate bg-white px-1.5 ${row ? "" : "font-semibold"} ${cell === 1 ? "max-sm:hidden" : cell && row ? "text-right font-mono" : ""}`}>{LEDGER[row]?.[cell]}</span>
      )),
    ])}
  </div>
);

const arrivals = [
  { kind: "PDF", lie: "lg:-rotate-5", sheet: <img src="/sample-pdf.webp" alt="A long invoice as a clean PDF" loading="lazy" className="w-full" /> },
  { kind: "Rough scan", lie: "lg:translate-y-8 lg:rotate-2", sheet: <img src="/sample-scan.webp" alt="A blurred, noisy and crooked scan of an invoice" loading="lazy" className="w-full" /> },
  { kind: "Bangla challan", lie: "lg:-translate-y-2 lg:-rotate-2", sheet: <img src="/sample-challan.webp" alt="A scanned VAT challan in Bangla" loading="lazy" className="w-full" /> },
  { kind: "Spreadsheet", lie: "lg:translate-y-6 lg:rotate-4", sheet: <Ledger /> },
];

const copies = [
  { paper: "bg-white", name: "White", means: "It adds up", what: "No check failed. Nobody has to open it.", example: <Tag tone="good">Checks passed</Tag> },
  {
    paper: "bg-canary",
    name: "Canary",
    means: "Good to know",
    what: "A value is missing, or a date reads two ways. Nothing is wrong yet.",
    example: <IssueNote issue={{ code: "", field: null, severity: "warning", message: "Day or month first? “05/11/2025” was read as 5 November 2025." }} />,
  },
  {
    paper: "bg-pink",
    name: "Pink",
    means: "It does not add up",
    what: "The sums disagree, a page is hard to read, or the same invoice came in twice. It waits for a person.",
    example: <IssueNote issue={{ code: "", field: null, severity: "error", message: "Line items add up to 1200.00, not 1250.00." }} />,
  },
];

const measured = [
  ["99.6%", "of fields right on 74 public scanned invoices"],
  ["98.2%", "of fields right on 62 Bangladeshi test invoices"],
  ["6 of 6", "planted faults caught, such as a total that does not add up"],
];

const wide = "mx-auto max-w-[84rem] px-5 lg:px-10";
const title = "text-3xl font-semibold tracking-tight lg:text-4xl";
const api = (
  <a href="/api/docs" className="flex min-h-11 items-center underline decoration-white/40 underline-offset-4 hover:decoration-white">
    API reference
  </a>
);

export function Landing({ signedIn }: { signedIn: boolean }) {
  const [moving, setMoving] = useState(() => !matchMedia("(prefers-reduced-motion: reduce)").matches);
  const enter = (className: string, text: string) => (
    <Link href={signedIn ? "/documents" : "/login"} className={button("bright", className)}>
      {signedIn ? "Open documents" : text}
    </Link>
  );
  return (
    <>
      <div data-still={moving ? undefined : ""} className="lit relative isolate overflow-x-clip text-white">
        <Backdrop />
        <header className={`${wide} flex items-center gap-6 py-3`}>
          <Logo className="mr-auto" />
          {api}
          {enter("", "Sign in")}
        </header>
        <main id="main">
          <section className={`${wide} grid items-center gap-12 pt-10 pb-20 lg:min-h-[calc(100dvh-4.5rem)] lg:grid-cols-[1fr_1.3fr] lg:gap-16`}>
            <div>
              <h1 className="text-4xl leading-[1.05] font-semibold tracking-tight sm:text-5xl xl:text-6xl">Docket reads invoices and shows its work.</h1>
              <p className="mt-6 max-w-[34rem] text-lg text-white/80">
                Drop in PDFs, scans, photos or spreadsheets, in English or Bangla. Values are marked where they were printed, and only invoices that fail
                a check wait for a person.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                {enter("px-6 text-lg lg:min-h-12", "Sign in to upload")}
                <button
                  type="button"
                  aria-label={moving ? "Pause the movement" : "Play the movement"}
                  onClick={() => setMoving(!moving)}
                  className="grid size-12 place-items-center rounded border border-white/40 text-white hover:bg-white/10"
                >
                  {moving ? <Pause size={18} aria-hidden /> : <Play size={18} aria-hidden />}
                </button>
              </div>
            </div>
            <Specimen moving={moving} picture="/sample-invoice.webp" alt="An invoice from Northwind Paper Co to Delmar Construction" values={INVOICE}>
              <div className="border-t border-line p-3">
                <IssueNote issue={{ code: "", field: "total", severity: "error", message: "Subtotal, tax and charges come to 30812.58, not 30902.58." }} />
              </div>
            </Specimen>
          </section>

          <section className={`${wide} pb-24 lg:pb-36`}>
            <h2 className={title}>Send it however it came</h2>
            <p className="mt-5 max-w-prose text-lg text-white/80">Clean PDFs, crooked scans, Bangla challans and Excel registers. One file may hold many invoices, and one invoice many pages.</p>
            <ul className="mt-12 grid grid-cols-2 gap-x-5 gap-y-10 lg:mt-16 lg:grid-cols-4 lg:gap-0">
              {arrivals.map(({ kind, lie, sheet }) => (
                <li key={kind} className={`relative text-ink transition duration-300 hover:z-10 lg:-mx-2 lg:hover:-translate-y-3 lg:hover:rotate-0 ${lie}`}>
                  <p className="absolute -top-4 left-4 bg-canary px-3 py-1 font-medium shadow-panel">{kind}</p>
                  <div className="aspect-4/5 overflow-hidden bg-white shadow-paper">{sheet}</div>
                </li>
              ))}
            </ul>
          </section>

          <div className="bg-linear-to-b from-white to-desk text-ink">
            <section className={`${wide} py-20 lg:py-28`}>
              <h2 className={title}>Three colours, like the copies in an invoice book</h2>
              <ol className="mt-10 grid gap-5 md:grid-cols-3 md:gap-0">
                {copies.map(({ paper, name, means, what, example }, n) => (
                  <li key={name} className={`${paper} relative flex flex-col p-6 pt-0 shadow-paper transition duration-300 hover:z-10 md:hover:-translate-y-2 lg:p-8 lg:pt-0 ${["md:-rotate-1", "md:mt-8 md:-ml-3 md:rotate-1", "md:mt-16 md:-ml-3 md:rotate-2"][n]}`}>
                    <span aria-hidden className="-mx-6 h-6 bg-[radial-gradient(circle,rgb(22_35_63/0.55)_3px,transparent_3.5px)] bg-size-[1rem_1.5rem] lg:-mx-8" />
                    <img src="/sample-invoice.webp" alt="" loading="lazy" className="mb-4 w-full mask-b-from-40% mix-blend-multiply" />
                    <p>{name}</p>
                    <h3 className="mt-1 text-2xl font-semibold tracking-tight">{means}</h3>
                    <p className="mt-3 mb-8">{what}</p>
                    <div className="mt-auto bg-white">{example}</div>
                  </li>
                ))}
              </ol>
            </section>
          </div>

          <div className="bg-linear-to-b from-desk to-white text-ink">
            <section className={`${wide} grid items-center gap-12 py-20 lg:grid-cols-[1.25fr_1fr] lg:gap-16 lg:py-28`}>
              <div className="order-last min-w-0 pb-8 lg:order-none">
                <Specimen moving={moving} picture="/sample-memo.webp" alt="A cash memo in Bangla from Sonali Stationery" values={MEMO} className="[--lean-y:13deg]" />
              </div>
              <div>
                <h2 className={title}>Bangla invoices, Bangla digits</h2>
                <p className="mt-5 max-w-prose text-lg text-muted">
                  VAT challans (Mushak 6.3), cash memos and registers. ২,৩১,০৬৬ is stored as a number, shown with lakh commas, and found whether you type
                  the digits in Bangla or in English.
                </p>
              </div>
            </section>
          </div>

          <div className="bg-linear-to-b from-white to-desk text-ink">
            <section className={`${wide} grid gap-12 py-20 lg:grid-cols-[1fr_1.25fr] lg:gap-16 lg:py-28`}>
              <div>
                <h2 className={title}>A PDF against the ledger</h2>
                <p className="mt-5 max-w-prose text-lg text-muted">
                  Pick any two documents. Invoices are paired by number, then by supplier, date and total, and the values that differ sit side by side.
                </p>
              </div>
              <div className="relative self-center pt-52 sm:pt-72">
                <div aria-hidden className="absolute top-0 left-[4%] h-80 w-[46%] -rotate-3 overflow-hidden bg-white shadow-paper sm:h-96">
                  <img src="/sample-bundle.webp" alt="" loading="lazy" className="w-full" />
                </div>
                <div aria-hidden className="absolute top-6 right-[4%] h-72 w-[46%] rotate-2 overflow-hidden bg-white shadow-paper sm:h-88">
                  <Ledger />
                </div>
                <div className="relative overflow-x-auto bg-white shadow-paper">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-line text-left text-sm text-muted">
                      {["Invoice", "PDF", "Ledger", "Result"].map((name) => (
                        <th key={name} className="px-2 py-3 font-normal sm:px-4">
                          {name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line max-sm:text-sm [&_td]:px-2 [&_td]:py-3 sm:[&_td]:px-4 [&_td]:whitespace-nowrap">
                    <tr>
                      <td className="font-medium">SI-97130</td>
                      <td className="bg-pink-soft font-mono">35,802.55</td>
                      <td className="bg-pink-soft font-mono">35,902.55</td>
                      <td><Tag tone="bad">Differs</Tag></td>
                    </tr>
                    <tr>
                      <td className="font-medium">INV-34110</td>
                      <td />
                      <td className="font-mono">14,612.40</td>
                      <td><Tag tone="look">No PDF</Tag></td>
                    </tr>
                    <tr>
                      <td className="font-medium">INV-58003</td>
                      <td className="font-mono">35,904.68</td>
                      <td className="font-mono">35,904.68</td>
                      <td><Tag tone="good">Match</Tag></td>
                    </tr>
                  </tbody>
                </table>
                </div>
              </div>
            </section>
          </div>

          <div className="lit [--lamp:50%_110%]">
          <section className={`${wide} py-20 lg:py-28`}>
            <h2 className={title}>Measured, not promised</h2>
            <dl className="mt-10 grid gap-10 md:grid-cols-3">
              {measured.map(([figure, about]) => (
                <div key={about} className="flex flex-col-reverse justify-end border-t border-white/30 pt-5">
                  <dt className="mt-2 max-w-60 text-white/80">{about}</dt>
                  <dd className="text-6xl font-semibold tracking-tight">{figure}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-10 max-w-prose text-white/80">Read with Gemini 3.5 Flash-Lite. The Bangladeshi set was made for this project, so real files will score lower.</p>
          </section>
          </div>
        </main>
        <footer className={`${wide} flex flex-wrap items-center gap-x-6 gap-y-2 py-8 text-white/80`}>
          <Logo />
          <p className="mr-auto">The invoices shown are test files with made-up companies.</p>
          {api}
        </footer>
      </div>
    </>
  );
}
