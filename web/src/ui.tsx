import { AlertTriangle, Check, CircleAlert } from "lucide-react";
import type { ButtonHTMLAttributes, PointerEvent, ReactNode } from "react";
import { Link } from "wouter";
import type { Issue } from "./api";

const looks = {
  primary: "bg-ink text-white shadow-key hover:bg-link",
  plain: "border border-line bg-white shadow-panel hover:border-muted",
  bright: "bg-canary text-ink shadow-key hover:bg-white",
};
export const button = (look: keyof typeof looks, className = "") =>
  `inline-flex min-h-11 items-center justify-center gap-2 rounded px-4 font-medium whitespace-nowrap transition active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50 lg:min-h-9 ${looks[look]} ${className}`;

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
  bad: "bg-pink-soft text-pink-ink",
  quiet: "bg-desk text-muted",
};
export type Tone = keyof typeof tones;

export const Tag = ({ tone, children }: { tone: Tone; children: ReactNode }) => (
  <span className={`inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-sm font-medium whitespace-nowrap ${tones[tone]}`}>
    {tone === "good" && <Check size={14} aria-hidden />}
    {children}
  </span>
);

export const IssueNote = ({ issue }: { issue: Issue }) => {
  const bad = issue.severity === "error";
  const Icon = bad ? CircleAlert : AlertTriangle;
  return (
    <p className={`flex gap-2 rounded-sm px-2 py-1 text-sm ${bad ? tones.bad : "bg-canary-soft text-canary-ink"}`}>
      <Icon size={16} className="mt-0.5 shrink-0" aria-hidden />
      {issue.message}
    </p>
  );
};

export const ErrorNote = ({ error }: { error: Error | null }) =>
  error && (
    <p role="alert" className="rounded-sm bg-pink-soft px-3 py-2 text-pink-ink">
      {error.message}
    </p>
  );

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="rounded border border-dashed border-line bg-white px-6 py-12 text-center">
    <p className="text-lg font-semibold">{title}</p>
    {children && <div className="mx-auto mt-1 max-w-prose text-muted">{children}</div>}
  </div>
);

export const Loading = () => (
  <p role="status" className="animate-[working_1.2s_infinite] py-12 text-center text-muted">
    Loading
  </p>
);

export function Pager({ total, limit, offset, go }: { total: number; limit: number; offset: number; go: (n: number) => void }) {
  if (total <= limit) return null;
  return (
    <nav aria-label="Pages of results" className="flex items-center justify-end gap-3 pt-3 text-muted">
      {offset + 1} to {Math.min(offset + limit, total)} of {total.toLocaleString("en")}
      <Button disabled={!offset} onClick={() => go(offset - limit)}>
        Previous
      </Button>
      <Button disabled={offset + limit >= total} onClick={() => go(offset + limit)}>
        Next
      </Button>
    </nav>
  );
}
