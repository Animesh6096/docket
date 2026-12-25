import { AlertTriangle, Check, CircleAlert } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { Issue } from "./api";

const looks = {
  primary: "bg-ink text-white hover:bg-link",
  plain: "border border-line bg-white hover:border-muted",
};

export function Button({
  look = "plain",
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { look?: keyof typeof looks }) {
  return (
    <button
      type="button"
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded px-4 font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50 lg:min-h-9 ${looks[look]} ${className}`}
      {...rest}
    />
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
