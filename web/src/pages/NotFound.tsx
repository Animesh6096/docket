import { useEffect } from "react";
import { Link, useLocation } from "wouter";
import { button, Logo, Paper } from "../ui";
import { Backdrop } from "./Backdrop";

/** The invoice for a page that is not there: Docket reads it, and marks a total of nothing. */
export function NotFound({ what = "page", visitor = false }: { what?: "page" | "document"; visitor?: boolean }) {
  const [path] = useLocation();
  useEffect(() => void (document.title = `No such ${what} | Docket`), [what]);
  return (
    <div data-bleed className="lit relative isolate flex min-h-full flex-col overflow-hidden text-white">
      <Backdrop />
      {visitor && <Logo className="self-start px-6 py-4 sm:px-12" />}
      <div className="mx-auto my-auto grid w-full max-w-7xl items-center gap-12 px-6 py-10 sm:px-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div>
          <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">This {what} does not exist.</h1>
          <p className="mt-4 max-w-sm text-lg text-white/80">Docket read the whole address and found nothing there. The link may be old, or have a typing mistake.</p>
          <Link href={visitor ? "/" : "/documents"} className={button("bright", "mt-8 lg:min-h-11")}>
            {visitor ? "Go to the home page" : "Go to documents"}
          </Link>
        </div>
        <div aria-hidden>
          <Paper className="mr-5 mb-6 sm:mx-8">
            <div className="relative bg-white p-6 shadow-paper transform-3d sm:p-10">
              <div className="flex items-start justify-between gap-4">
                <p className="text-8xl leading-none font-bold tracking-tighter sm:text-9xl">404</p>
                <p className="text-right font-semibold uppercase sm:text-xl">Not found</p>
              </div>
              <p className="mt-6 text-sm text-muted">Address</p>
              <p className="truncate font-mono">{path}</p>
              <div className="mt-6 grid grid-cols-[1fr_auto_auto] gap-x-6 border-t border-ink pt-2 [&>*:nth-child(3n+1)]:truncate [&>*:not(:nth-child(3n+1))]:text-right">
                <b>Description</b>
                <b>Qty</b>
                <b>Amount</b>
                <span>Missing {what}</span>
                <span className="amount">0</span>
                <span className="amount">0.00</span>
              </div>
              <p className="mt-8 flex items-center justify-end gap-6 font-semibold transform-3d">
                Total found
                <span className="amount bg-canary px-3 py-1 text-xl shadow-paper outline outline-ink/50 sm:translate-z-8">0.00</span>
              </p>
              <span className="absolute inset-0 overflow-hidden">
                <span className="block size-full -translate-y-full animate-[scan_5s_ease-in-out] border-b-2 border-canary bg-linear-to-t from-canary/40 to-transparent to-30%" />
              </span>
            </div>
          </Paper>
        </div>
      </div>
    </div>
  );
}
