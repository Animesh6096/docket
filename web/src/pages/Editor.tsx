import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { client, ok, proofOf, type Change, type Doc, type Invoice, type LineItem } from "../api";
import { count, label } from "../format";
import { Button, ErrorNote, IssueNote, Tag } from "../ui";
import { Clip, type Spot } from "./Viewer";

const NUMBER = String.raw`-?\d+(\.\d+)?`;
const DETAILS = ["invoice_number", "invoice_date", "supplier_name", "customer_name", "currency"] as const;
const SUM = ["subtotal", "discount", "shipping", "tax", "total"] as const;
const LINE = ["description", "quantity", "unit_price", "amount"] as const;
type Field = (typeof DETAILS)[number] | (typeof SUM)[number];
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
      if (approved) open(next ?? invoice);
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
      <div key={field} onFocus={reveal} onMouseEnter={reveal} className={`-mx-2 rounded-sm px-2 py-1.5 transition-colors ${active ? "bg-canary-soft" : ""}`}>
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
  const amount = { inputMode: "decimal", pattern: NUMBER, title: "A plain number such as 1234.50", className: "input amount" } as const;

  return (
    <form
      action={() => save.mutate(false)}
      data-unsaved={changed || undefined}
      className={`border-t-6 bg-white shadow-paper ${invoice.needs_review ? "border-canary" : "border-green"}`}
    >
      <div className="flex flex-wrap items-center gap-3 border-b border-dashed border-muted/60 px-5 py-4">
        <h2 className="mr-auto text-xl font-semibold">{invoice.invoice_number ?? "Invoice without a number"}</h2>
        {invoice.needs_review ? <Tag tone="look">Needs review</Tag> : <Tag tone="good">{invoice.reviewed_at ? "Approved" : "Checks passed"}</Tag>}
      </div>
      <div className="px-5 py-3">
        {about(null).map((issue, n) => (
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

      <div className="border-t border-line px-5 py-3">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="font-semibold">{count(lines.length, "line item")}</h3>
          <Button onClick={() => setLines([...lines, { description: "", quantity: null, unit_price: null, amount: null }])}>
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
          <div className="max-h-96 overflow-auto">
            <table className="w-full min-w-[36rem] table-fixed text-sm">
              <thead className="sticky top-0 bg-white">
                <tr className="text-left text-muted">
                  {LINE.map((name) => (
                    <th key={name} className={`p-1 font-normal ${name === "description" ? "w-[38%]" : "text-right"}`}>
                      {label(name)}
                    </th>
                  ))}
                  <th className="w-11">
                    <span className="sr-only">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line, n) => {
                  const proof = lines.length === invoice.line_items.length ? proofOf(invoice, "line_items", n) : null;
                  const reveal = () => proof && show(proof);
                  return (
                    <tr key={n} onFocus={reveal} onMouseEnter={reveal} className={proof?.box && spot?.box === proof.box ? "bg-canary-soft" : ""}>
                      {LINE.map((name) => (
                        <td key={name} className="p-0.5">
                          <input
                            aria-label={`${label(name)}, line ${n + 1}`}
                            {...(name === "description" ? { className: "input px-2" } : { ...amount, className: "input amount px-2" })}
                            value={line[name] ?? ""}
                            onChange={(e) => setLines(lines.map((l, at) => (at === n ? { ...l, [name]: e.target.value || null } : l)))}
                          />
                        </td>
                      ))}
                      <td>
                        <button
                          type="button"
                          aria-label={`Remove line ${n + 1}`}
                          onClick={() => setLines(lines.filter((_, at) => at !== n))}
                          className="grid size-11 place-items-center text-muted hover:text-pink-ink lg:size-9"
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
            {row(field, text(field, amount))}
          </div>
        ))}
      </div>

      <div className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-line bg-white px-5 py-3">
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
