import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useState, type InputHTMLAttributes, type ReactNode } from "react";
import { client, ok, proofOf, type Change, type Doc, type Invoice, type LineItem } from "../api";
import { amount, count, label } from "../format";
import { tell } from "../popups";
import { Button, edge, ErrorNote, InvoiceTag, IssueNote } from "../ui";
import { Clip, type Spot } from "./Viewer";

const PLAIN = /^-?\d+(\.\d+)?$/;
const DETAILS = ["invoice_number", "invoice_date", "supplier_name", "customer_name", "currency"] as const;
const SUM = ["subtotal", "discount", "shipping", "tax", "total"] as const;
const LINE = ["description", "quantity", "unit_price", "amount"] as const;
type Field = (typeof DETAILS)[number] | (typeof SUM)[number];
type AmountProps = Omit<InputHTMLAttributes<HTMLInputElement>, "value"> & { value: string; currency: string | null; change: (value: string | null) => void };

/** Reads 1,234.50 while it rests and 1234.50 while it is typed in. */
function Amount({ value, currency, change, className = "", ...rest }: AmountProps) {
  const [typing, setTyping] = useState(false);
  return (
    <input
      inputMode="decimal"
      pattern="-?[\d,]+(\.\d+)?"
      title="A number such as 1234.50"
      className={`input amount ${className}`}
      value={typing || !PLAIN.test(value) ? value : amount(value, currency)}
      onFocus={() => setTyping(true)}
      onBlur={() => setTyping(false)}
      onChange={(e) => change(e.target.value.replaceAll(",", "") || null)}
      {...rest}
    />
  );
}

type Props = { invoice: Invoice; doc: Doc; spot: Spot | null; show: (spot: Spot | null) => void; next?: Invoice; open: (invoice: Invoice) => void };

export function Editor({ invoice, doc, spot, show, next, open }: Props) {
  const cache = useQueryClient();
  const [draft, setDraft] = useState<Partial<Change>>({});
  const changed = Object.keys(draft).length;
  const save = useMutation({
    mutationFn: (approved: boolean) =>
      ok(client.PATCH("/api/invoices/{invoice_id}", { params: { path: { invoice_id: invoice.id } }, body: { ...draft, approved } as Change })),
    onSuccess: async (_, approved) => {
      await Promise.all(["invoices", "documents"].map((key) => cache.invalidateQueries({ queryKey: [key] })));
      setDraft({});
      if (approved) {
        tell(`${invoice.invoice_number ?? "Invoice"} approved`, next && `Next to check: ${next.invoice_number ?? "invoice without a number"}`);
        open(next ?? invoice);
      }
    },
  });
  const lines: LineItem[] = draft.line_items ?? invoice.line_items;
  const setLines = (line_items: LineItem[]) => setDraft({ ...draft, line_items });
  const about = (field: string | null) => invoice.issues.filter((issue) => issue.field === field);

  const row = (field: Field, input: ReactNode) => {
    const proof = proofOf(invoice, field);
    const active = !!proof?.box && spot?.box === proof.box;
    const reveal = () => proof && show(proof);
    return (
      <div key={field} onFocus={reveal} onMouseEnter={reveal} className={`-mx-2 rounded-lg px-2 py-1.5 transition-colors ${active ? "bg-canary-soft" : ""}`}>
        <div className="grid items-center gap-x-3 gap-y-1 sm:grid-cols-[8.5rem_minmax(0,1fr)_minmax(0,0.8fr)]">
          <label htmlFor={field} className="text-muted">
            {label(field)}
          </label>
          {input}
          {proof?.box ? (
            <button type="button" onClick={reveal} aria-label={`${proof.text}, show ${label(field).toLowerCase()} on page ${proof.page}`} className="flex min-h-7 max-w-full min-w-0 items-center justify-self-start overflow-hidden text-left">
              <Clip doc={doc} spot={proof} />
              {doc.kind !== "pdf" && doc.kind !== "image" && <span className="font-mono text-sm text-muted">{proof.text}</span>}
            </button>
          ) : (
            <span className="text-sm text-muted">{proof?.corrected ? "Typed by a reviewer" : invoice[field] == null ? "" : "Not located on the page"}</span>
          )}
        </div>
        <div className="mt-1 space-y-1 empty:hidden">
          {about(field).map((issue, n) => (
            <IssueNote key={n} issue={issue} />
          ))}
        </div>
      </div>
    );
  };
  const value = (field: Field) => (field in draft ? draft[field] : invoice[field]) ?? "";
  const text = (field: Field, props = {}) => (
    <input
      id={field}
      className="input"
      value={value(field)}
      onChange={(e) => setDraft({ ...draft, [field]: e.target.value || null })}
      {...props}
    />
  );
  const currency = value("currency") as string | null;
  const errors = invoice.needs_review ? invoice.issues.filter((issue) => issue.severity === "error") : [];
  const cell = (name: (typeof LINE)[number], n: number, props: { value: string; className: string; "aria-label": string }) => {
    const change = (to: string | null) => setLines(lines.map((l, at) => (at === n ? { ...l, [name]: to } : l)));
    if (name === "unit_price" || name === "amount") return <Amount {...props} currency={currency} change={change} />;
    const quantity = name === "quantity" && ({ inputMode: "decimal", pattern: PLAIN.source.slice(1, -1), title: "A number such as 1.5" } as const);
    return <input {...props} {...quantity} className={`${props.className} ${quantity ? "input amount" : "input"}`} onChange={(e) => change(e.target.value || null)} />;
  };

  return (
    <form
      action={() => save.mutate(false)}
      data-unsaved={changed || undefined}
      className="overflow-clip panel"
    >
      <div className={`flex flex-wrap items-center gap-3 border-t-6 bg-head px-5 py-4 ${edge(invoice)}`}>
        <h2 className="mr-auto text-xl font-semibold">{invoice.invoice_number ?? "Invoice without a number"}</h2>
        <InvoiceTag invoice={invoice} />
        {!!errors.length && (
          <ul aria-label="To check" className="max-h-40 w-full space-y-1 overflow-auto">
            {errors.map((issue, n) => (
              <li key={n}>
                {issue.field ? (
                  <button type="button" onClick={() => document.getElementById(issue.field!)?.focus()} className="w-full text-left">
                    <IssueNote issue={issue}>
                      <span className="ml-auto pl-2 whitespace-nowrap underline">Go to {label(issue.field).toLowerCase()}</span>
                    </IssueNote>
                  </button>
                ) : (
                  <IssueNote issue={issue} />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="border-t border-line px-5 py-3">
        {about(null).filter((issue) => !errors.includes(issue)).map((issue, n) => (
          <IssueNote key={n} issue={issue} />
        ))}
        {DETAILS.map((field) =>
          row(
            field,
            text(
              field,
              field === "invoice_date"
                ? { type: "date" }
                : field === "currency"
                  ? { pattern: "[A-Z]{3}", title: "A three-letter code such as USD", maxLength: 3 }
                  : {},
            ),
          ),
        )}
      </div>

      <div id="line_items" tabIndex={-1} className="scroll-mt-4 border-t border-line px-5 py-3">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="font-semibold">{count(lines.length, "line item")}</h3>
          <Button look="ghost" onClick={() => setLines([...lines, { description: "", quantity: null, unit_price: null, amount: null }])}>
            <Plus size={16} aria-hidden />
            Add line
          </Button>
        </div>
        <div className="mb-2 space-y-1 empty:hidden">
          {about("line_items").map((issue, n) => (
            <IssueNote key={n} issue={issue} />
          ))}
        </div>
        {!!lines.length && (
          <div className="-mx-2 max-h-96 overflow-auto">
            <table className="w-full min-w-[36rem] table-fixed text-sm">
              <thead className="sticky top-0 z-1 bg-white shadow-[inset_0_-1px_var(--color-line)]">
                <tr className="text-left text-muted">
                  {LINE.map((name) => (
                    <th key={name} className={`px-2.5 py-1.5 font-medium ${name === "description" ? "w-[38%]" : "text-right"}`}>
                      {label(name)}
                    </th>
                  ))}
                  <th className="w-11">
                    <span className="sr-only">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {lines.map((line, n) => {
                  const proof = lines.length === invoice.line_items.length ? proofOf(invoice, "line_items", n) : null;
                  const reveal = () => proof && show(proof);
                  return (
                    <tr key={n} onFocus={reveal} onMouseEnter={reveal} className={`transition-colors ${proof?.box && spot?.box === proof.box ? "bg-canary-soft" : ""}`}>
                      {LINE.map((name) => (
                        <td key={name} className="p-0.5">
                          {cell(name, n, { "aria-label": `${label(name)}, line ${n + 1}`, value: String(line[name] ?? ""), className: "quiet px-2" })}
                        </td>
                      ))}
                      <td>
                        <button
                          type="button"
                          aria-label={`Remove line ${n + 1}`}
                          onClick={() => setLines(lines.filter((_, at) => at !== n))}
                          className="grid size-11 place-items-center rounded-md text-muted transition-colors hover:text-pink-ink lg:size-9"
                        >
                          <Trash2 size={16} aria-hidden />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="border-t border-line px-5 py-3">
        {SUM.map((field) => (
          <div key={field} className={field === "total" ? "mt-1 border-t border-ink pt-1 font-medium" : ""}>
            {row(field, <Amount id={field} value={String(value(field))} currency={currency} change={(to) => setDraft({ ...draft, [field]: to })} />)}
          </div>
        ))}
      </div>

      <div className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-line bg-head px-5 py-3">
        {save.error && <ErrorNote error={save.error} />}
        <span role="status" className="mr-auto text-sm text-muted">
          {save.isPending ? "Saving" : changed ? "Unsaved changes" : save.isSuccess ? "Saved, all checks ran again" : ""}
        </span>
        <Button type="submit" disabled={!changed || save.isPending}>
          Save
        </Button>
        <Button
          look="primary"
          disabled={save.isPending || (!changed && !!invoice.reviewed_at)}
          onClick={(e) => e.currentTarget.form?.reportValidity() && save.mutate(true)}
        >
          {next ? "Approve, open next" : "Approve"}
        </Button>
      </div>
    </form>
  );
}
