import { AlertTriangle, Check, CircleAlert, type LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes, PointerEvent, ReactNode } from "react";
import { Link } from "wouter";
import type { Invoice, Issue } from "./api";
import { amount } from "./format";

const looks = {
  primary: "bg-ink text-white shadow-key hover:bg-link",
  plain: "border border-line bg-white shadow-panel hover:border-muted",
  bright: "bg-canary text-ink shadow-key hover:bg-white",
  danger: "bg-pink-ink text-white shadow-key hover:bg-ink",
  ghost: "hover:bg-desk aria-pressed:bg-desk",
};
export const button = (look: keyof typeof looks, className = "") =>
  `inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 font-medium whitespace-nowrap transition duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 lg:min-h-9 ${looks[look]} ${className}`;

export const Logo = ({ to = "/", className = "" }: { to?: string; className?: string }) => (
  <Link href={to} className={`flex items-center gap-2.5 py-2 text-xl font-semibold tracking-tight ${className}`}>
    <img src="/icon.svg" alt="" className="size-9" />
    Docket
  </Link>
);

const turn = ({ currentTarget: stage, clientX, clientY }: PointerEvent<HTMLElement>) => {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const { left, top, width, height } = stage.getBoundingClientRect();
  stage.style.setProperty("--x", String((clientX - left) / width - 0.5));
  stage.style.setProperty("--y", String((clientY - top) / height - 0.5));
};

/** A sheet on its canary and pink copies, seen at an angle. Children may rise off it with translate-z. */
export const Paper = ({ className = "", children }: { className?: string; children: ReactNode }) => (
  <div onPointerMove={turn} className={`perspective-[1600px] ${className}`}>
    <div className="leaning relative text-ink transform-3d">
      <div aria-hidden className="absolute inset-0 translate-x-5 translate-y-6 rotate-[1.6deg] bg-pink shadow-paper sm:-translate-z-16" />
      <div aria-hidden className="absolute inset-0 translate-x-2.5 translate-y-3 rotate-[0.8deg] bg-canary shadow-paper sm:-translate-z-8" />
      {children}
    </div>
  </div>
);

export function Button({
  look = "plain",
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { look?: keyof typeof looks }) {
  return (
    <button type="button" className={button(look, className)} {...rest} />
  );
}

const tones = {
  good: "bg-green-soft text-green",
  look: "bg-canary text-ink",
  review: "bg-pink text-ink",
  bad: "bg-pink-soft text-pink-ink",
  quiet: "bg-desk text-muted",
};
export type Tone = keyof typeof tones;

export const Tag = ({ tone, children }: { tone: Tone; children: ReactNode }) => (
  <span className={`inline-flex items-center gap-1.5 rounded-full align-middle px-2.5 py-0.5 text-sm font-medium whitespace-nowrap ${tones[tone]}`}>
    {tone === "good" ? <Check size={14} aria-hidden /> : <span aria-hidden className="size-1.5 rounded-full bg-current" />}
    {children}
  </span>
);

export const InvoiceTag = ({ invoice }: { invoice: Invoice }) =>
  invoice.needs_review ? <Tag tone="review">Needs review</Tag> : <Tag tone="good">{invoice.reviewed_at ? "Approved" : "Checks passed"}</Tag>;

/** Pink waits for a person, canary passed with a remark, green is clean or approved. */
export const edge = ({ needs_review, reviewed_at, issues }: Invoice) =>
  needs_review ? "border-pink" : issues.length && !reviewed_at ? "border-canary" : "border-green";

/** A result with its number, which narrows the list to it. */
export const Chip = ({ n, on, pick, children }: { n: number; on: boolean; pick: () => void; children: ReactNode }) => (
  <button
    type="button"
    aria-pressed={on}
    onClick={pick}
    className={`flex min-h-11 items-center gap-2 rounded-full border py-1 pr-4 pl-1.5 transition-colors lg:min-h-9 ${on ? "border-ink bg-ink text-white" : "border-line bg-white hover:border-muted"}`}
  >
    <span className={`min-w-7 rounded-full px-2 text-center font-mono ${on ? "bg-white/20" : "bg-desk"}`}>{n}</span>
    {children}
  </button>
);

/** An amount that lines up with the ones above it, its currency kept in the background. */
export const Money = ({ value, currency }: { value: string | null; currency: string | null }) =>
  value != null && (
    <span className="amount whitespace-nowrap">
      {amount(value, currency)} <span className="text-[0.8em] text-muted">{currency}</span>
    </span>
  );

export const IssueNote = ({ issue, children }: { issue: Issue; children?: ReactNode }) => {
  const bad = issue.severity === "error";
  const Icon = bad ? CircleAlert : AlertTriangle;
  return (
    <span className={`flex gap-2 rounded-md px-2.5 py-1.5 text-sm ${bad ? tones.bad : "bg-canary-soft text-canary-ink"}`}>
      <Icon size={16} className="mt-0.5 shrink-0" aria-hidden />
      {issue.message}
      {children}
    </span>
  );
};

export const ErrorNote = ({ error }: { error: Error | null }) =>
  error && (
    <p role="alert" className="rounded-lg bg-pink-soft px-3 py-2 text-pink-ink">
      {error.message}
    </p>
  );

/** Nothing here yet: an icon on the three copies of the invoice book, and what to do about it. */
export const Empty = ({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: ReactNode }) => (
  <div className="grid place-items-center px-6 py-14 text-center panel">
    <span aria-hidden className="relative mb-6 grid h-16 w-13 place-items-center rounded-md border border-line bg-white shadow-panel before:absolute before:inset-0 before:-z-1 before:translate-x-1.5 before:rotate-10 before:rounded-md before:bg-canary after:absolute after:inset-0 after:-z-1 after:-translate-x-1.5 after:-rotate-10 after:rounded-md after:bg-pink isolate">
      <span className="absolute inset-0 rounded-md bg-white" />
      <Icon size={24} className="relative" />
    </span>
    <p className="text-xl font-semibold">{title}</p>
    {children && <div className="mt-1.5 max-w-prose text-muted">{children}</div>}
  </div>
);

/** The shape of what is coming, so nothing jumps when it arrives. */
export const Loading = ({ rows = 0 }: { rows?: number }) => (
  <div role="status" className={rows ? "divide-y divide-line overflow-hidden panel" : "py-12 text-center text-muted"}>
    <span className={rows ? "sr-only" : "animate-[working_1.2s_infinite]"}>Loading</span>
    {Array.from({ length: rows }, (_, n) => (
      <div key={n} aria-hidden className="flex animate-[working_1.2s_infinite] items-center gap-4 px-4 py-3">
        <span className="h-10 w-9 rounded bg-desk" />
        <span className="h-3 w-1/4 rounded-full bg-desk" />
        <span className="ml-auto h-3 w-1/6 rounded-full bg-desk" />
      </div>
    ))}
  </div>
);

export function Pager({ total, limit, offset, go }: { total: number; limit: number; offset: number; go: (n: number) => void }) {
  if (total <= limit) return null;
  return (
    <nav aria-label="Pages of results" className="flex items-center justify-end gap-2 pt-3 text-muted">
      <span className="mr-auto">
        {offset + 1} to {Math.min(offset + limit, total)} of {total.toLocaleString("en")}
      </span>
      <Button disabled={!offset} onClick={() => go(offset - limit)}>
        Previous
      </Button>
      <Button disabled={offset + limit >= total} onClick={() => go(offset + limit)}>
        Next
      </Button>
    </nav>
  );
}
