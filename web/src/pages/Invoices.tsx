import { Popover } from "@base-ui/react/popover";
import { useQuery } from "@tanstack/react-query";
import { ReceiptText, Search, SearchX, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "wouter";
import { client, ok, type Hit, type Invoice } from "../api";
import { count, date } from "../format";
import { Export } from "../popups";
import { button, Button, Empty, ErrorNote, InvoiceTag, Loading, Money, Pager } from "../ui";

const LIMIT = 50;
const FILTERS = {
  supplier: "Supplier",
  number: "Invoice number",
  date_from: "From",
  date_to: "To",
  min_total: "Lowest total",
  max_total: "Highest total",
  currency: "Currency",
  needs_review: "Needs review",
};
type Filter = keyof typeof FILTERS;
const names = Object.keys(FILTERS) as Filter[];

export function Invoices() {
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(false);
  const q = params.get("q") ?? "";
  const offset = Number(params.get("offset") ?? 0);
  const filters = Object.fromEntries(names.flatMap((name) => (params.get(name) ? [[name, params.get(name)!]] : [])));
  const list = useQuery({
    queryKey: ["invoices", { ...filters, offset }],
    queryFn: () => ok(client.GET("/api/invoices", { params: { query: { ...filters, offset, limit: LIMIT } } })),
    placeholderData: (previous) => previous,
    enabled: !q,
  });
  const hits = useQuery({
    queryKey: ["search", { ...filters, q }],
    queryFn: () => ok(client.GET("/api/search", { params: { query: { ...filters, q, limit: 40 } } })),
    placeholderData: (previous) => previous,
    enabled: !!q,
  });
  useEffect(() => void (document.title = "Invoices | Docket"), []);
  const shown = q ? hits : list;

  /** Starts from the first page whenever what is asked for changes. */
  const change = (values: Partial<Record<Filter | "q", string>>) =>
    setParams((now) => {
      now.delete("offset");
      for (const [name, value = ""] of Object.entries(values)) value.trim() ? now.set(name, value.trim()) : now.delete(name);
      return now;
    });
  const field = (name: Filter, props = {}) => (
    <label className="grid gap-1.5 text-sm text-muted">
      {FILTERS[name]}
      <input name={name} defaultValue={params.get(name) ?? ""} className="input text-ink" {...props} />
    </label>
  );
  const active = names.filter((name) => params.get(name));

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3">
        <h1 className="mr-auto text-3xl font-semibold tracking-tight">
          Invoices
          {!q && !!list.data?.total && <span className="ml-3 text-base font-normal tracking-normal text-muted md:max-lg:hidden">{count(list.data.total, "invoice")}</span>}
        </h1>
        <form key={q} action={(data) => change({ q: String(data.get("q")) })} className="flex w-full gap-2 md:w-88 lg:w-96 xl:w-120">
          <label className="relative grow">
            <span className="sr-only">Search inside documents</span>
            <Search size={18} aria-hidden className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
            <input name="q" type="search" defaultValue={q} placeholder="Words or meaning, such as frozen fruit" className="input pl-10" />
          </label>
          <Button type="submit" look="primary">
            Search
          </Button>
        </form>
        <Popover.Root open={open} onOpenChange={setOpen}>
          <Popover.Trigger className={button("plain", "max-md:flex-1")}>
            <SlidersHorizontal size={16} aria-hidden />
            Filters{!!active.length && ` (${active.length})`}
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner sideOffset={6} align="end" className="z-30">
              <Popover.Popup className="scroller pop max-h-(--available-height) w-96 max-w-(--available-width)">
                <form
                  action={(data) => {
                    change(Object.fromEntries(names.map((name) => [name, String(data.get(name) ?? "")])));
                    setOpen(false);
                  }}
                >
                  <div className="grid grid-cols-2 gap-3 p-4">
                    <Popover.Title className="col-span-2 text-lg font-semibold">Filters</Popover.Title>
                    {field("supplier")}
                    {field("number")}
                    {field("date_from", { type: "date" })}
                    {field("date_to", { type: "date" })}
                    {field("min_total", { inputMode: "decimal", pattern: String.raw`\d+(\.\d+)?`, title: "A number such as 1234.50" })}
                    {field("max_total", { inputMode: "decimal", pattern: String.raw`\d+(\.\d+)?`, title: "A number such as 1234.50" })}
                    {field("currency", { maxLength: 3 })}
                    <label className="flex min-h-11 items-center gap-2 self-end lg:min-h-9">
                      <input type="checkbox" name="needs_review" value="true" defaultChecked={!!params.get("needs_review")} className="size-5 accent-ink" />
                      Needs review
                    </label>
                  </div>
                  <div className="flex justify-end border-t border-line bg-head px-4 py-3">
                    <Button type="submit" look="primary">
                      Apply
                    </Button>
                  </div>
                </form>
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
        {!q && <Export query={filters} disabled={!list.data?.total} className="max-md:flex-1" />}
      </div>
      {!!(q || active.length) && (
        <div role="group" aria-label="Filters in use" className="-mt-1 mb-4 flex shrink-0 flex-wrap items-center gap-2">
          {active.map((name) => (
            <button
              key={name}
              type="button"
              aria-label={`Remove ${FILTERS[name].toLowerCase()}`}
              onClick={() => change({ [name]: "" })}
              className="flex min-h-11 max-w-full items-center gap-2 rounded-full border border-line bg-white pr-2.5 pl-3.5 transition-colors hover:border-muted lg:min-h-8"
            >
              {name === "needs_review" ? (
                FILTERS[name]
              ) : (
                <span className="truncate">
                  <span className="text-muted">{FILTERS[name]}</span> <span className="font-medium">{name.startsWith("date") ? date(params.get(name)) : params.get(name)}</span>
                </span>
              )}
              <X size={14} className="shrink-0 text-muted" aria-hidden />
            </button>
          ))}
          <Button look="ghost" className="lg:min-h-8" onClick={() => setParams({})}>
            Clear
          </Button>
        </div>
      )}

      <ErrorNote error={shown.error} />
      {shown.isPending && <Loading rows={8} />}
      {q && hits.data && (hits.data.length ? <Hits hits={hits.data} /> : <Empty icon={SearchX} title="Nothing found">Try fewer words or clear a filter.</Empty>)}
      {!q && list.data && (list.data.total ? <Table invoices={list.data.items} /> : <Empty icon={ReceiptText} title="No invoice matches">Clear a filter, or upload a document.</Empty>)}
      {!q && (
        <Pager
          total={list.data?.total ?? 0}
          limit={LIMIT}
          offset={offset}
          go={(n) =>
            setParams((now) => {
              now.set("offset", String(n));
              return now;
            })
          }
        />
      )}
    </>
  );
}

const link = (invoice: Invoice) => `/documents/${invoice.document_id}?invoice=${invoice.id}`;

function Table({ invoices }: { invoices: Invoice[] }) {
  return (
    <div className="scroller panel">
      <table className="w-full max-sm:[&_:is(td,th)]:px-2">
        <thead className="sticky top-0 z-10 bg-head shadow-[inset_0_-1px_var(--color-line)]">
          <tr className="text-left text-sm text-muted">
            <th className="px-4 py-2.5 font-medium">Number</th>
            <th className="hidden px-4 py-2.5 font-medium sm:table-cell">Supplier</th>
            <th className="hidden px-4 py-2.5 font-medium lg:table-cell">Customer</th>
            <th className="hidden px-4 py-2.5 font-medium md:table-cell">Date</th>
            <th className="px-4 py-2.5 text-right font-medium">Total</th>
            <th className="hidden px-4 py-2.5 font-medium xl:table-cell">Document</th>
            <th className="hidden px-4 py-2.5 font-medium sm:table-cell">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {invoices.map((invoice) => (
            <tr key={invoice.id} className="relative transition-colors hover:bg-desk/70">
              <td className="px-4 py-2.5 font-medium">
                <Link href={link(invoice)} className="after:absolute after:inset-0">
                  {invoice.invoice_number ?? "No number"}
                </Link>
                <span className="block text-sm font-normal text-muted sm:hidden">{[invoice.supplier_name, date(invoice.invoice_date)].filter(Boolean).join(", ")}</span>
              </td>
              <td className="hidden px-4 py-2.5 sm:table-cell">
                <span className="flex items-center gap-3">
                  <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-lg bg-desk font-semibold text-muted uppercase">
                    {invoice.supplier_name?.[0]}
                  </span>
                  {invoice.supplier_name}
                </span>
              </td>
              <td className="hidden px-4 py-2.5 lg:table-cell">{invoice.customer_name}</td>
              <td className="hidden px-4 py-2.5 whitespace-nowrap md:table-cell">{date(invoice.invoice_date)}</td>
              <td className="px-4 py-2.5 text-right">
                <Money value={invoice.total} currency={invoice.currency} />
                <span className="mt-1 block sm:hidden">
                  <InvoiceTag invoice={invoice} />
                </span>
              </td>
              <td className="hidden max-w-56 truncate px-4 py-2.5 text-muted xl:table-cell">{invoice.document_name}</td>
              <td className="hidden px-4 py-2.5 sm:table-cell">
                <InvoiceTag invoice={invoice} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The server marks matched words with ⟦ ⟧. They are turned into elements here, never into HTML. */
const highlight = (snippet: string): ReactNode[] =>
  snippet.split(/⟦(.*?)⟧/).map((part, n) => (n % 2 ? <mark key={n} className="rounded-xs bg-canary px-0.5">{part}</mark> : part));

const Hits = ({ hits }: { hits: Hit[] }) => (
  <ol aria-label="Results" className="scroller divide-y divide-line panel">
    {hits.map((hit) => (
      <li key={`${hit.document_id}-${hit.page}`}>
        <Link
          href={`/documents/${hit.document_id}?page=${hit.page}${hit.invoice_id ? `&invoice=${hit.invoice_id}` : ""}`}
          className="grid gap-x-6 gap-y-1 px-4 py-3 transition-colors hover:bg-desk/70 md:grid-cols-[1fr_auto]"
        >
          <span className="font-medium">
            {hit.invoice_number ?? hit.document_name}
            {hit.supplier_name && <span className="font-normal text-muted">, {hit.supplier_name}</span>}
          </span>
          <span>
            <Money value={hit.total} currency={hit.currency} />
          </span>
          <span className="text-sm text-muted md:col-span-2">
            <span className="line-clamp-2">{highlight(hit.snippet)}</span>
            {hit.document_name}, page {hit.page}
            {!hit.snippet.includes("⟦") && ", similar in meaning"}
          </span>
        </Link>
      </li>
    ))}
  </ol>
);
