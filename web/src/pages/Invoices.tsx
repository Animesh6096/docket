import { useQuery } from "@tanstack/react-query";
import { Search, SlidersHorizontal } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "wouter";
import { client, ok, type Hit, type Invoice } from "../api";
import { count, date, money } from "../format";
import { Button, Empty, ErrorNote, InvoiceTag, Loading, Pager } from "../ui";

const LIMIT = 50;
const FILTERS = ["supplier", "number", "currency", "date_from", "date_to", "min_total", "max_total", "needs_review"] as const;

export function Invoices() {
  const [params, setParams] = useSearchParams();
  const [form, setForm] = useState(0);
  const [open, setOpen] = useState(false); // on phones, where the filters would fill the screen
  const q = params.get("q") ?? "";
  const offset = Number(params.get("offset") ?? 0);
  const filters = Object.fromEntries(FILTERS.flatMap((name) => (params.get(name) ? [[name, params.get(name)]] : [])));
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

  const search = (data: FormData) =>
    setParams([...data].flatMap(([key, value]) => (String(value).trim() ? [[key, String(value).trim()] as [string, string]] : [])));
  const field = (name: (typeof FILTERS)[number], title: string, props = {}) => (
    <label className="space-y-1 text-sm text-muted">
      {title}
      <input name={name} defaultValue={params.get(name) ?? ""} className="input text-ink" {...props} />
    </label>
  );

  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold">
        Invoices
        {!q && !!list.data?.total && <span className="ml-3 text-base font-normal text-muted">{count(list.data.total, "invoice")}</span>}
      </h1>
      <form key={form} action={search} className="mb-5 flex flex-col gap-4 panel p-4">
        <div className="flex gap-2">
          <label className="relative grow">
            <span className="sr-only">Search inside documents</span>
            <Search size={18} aria-hidden className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
            <input name="q" type="search" defaultValue={q} placeholder="Words or meaning, such as frozen fruit" className="input pl-10" />
          </label>
          <Button type="submit" look="primary">
            Search
          </Button>
        </div>
        <Button aria-expanded={open} onClick={() => setOpen(!open)} className="w-full md:hidden">
          <SlidersHorizontal size={16} aria-hidden />
          Filters{!!Object.keys(filters).length && ` (${Object.keys(filters).length})`}
        </Button>
        <div className={`grid grid-cols-2 items-end gap-3 ${open ? "" : "max-md:hidden"} md:grid-cols-4 xl:grid-cols-[2fr_1.5fr_1fr_1fr_1fr_1fr_1fr_auto_auto]`}>
          {field("supplier", "Supplier")}
          {field("number", "Invoice number")}
          {field("date_from", "From", { type: "date" })}
          {field("date_to", "To", { type: "date" })}
          {field("min_total", "Lowest total", { inputMode: "decimal", pattern: String.raw`\d+(\.\d+)?` })}
          {field("max_total", "Highest total", { inputMode: "decimal", pattern: String.raw`\d+(\.\d+)?` })}
          {field("currency", "Currency", { maxLength: 3 })}
          <label className="flex min-h-11 items-center gap-2 whitespace-nowrap lg:min-h-9">
            <input type="checkbox" name="needs_review" value="true" defaultChecked={!!params.get("needs_review")} className="size-5 accent-ink" />
            Needs review
          </label>
          <Button onClick={() => (setParams({}), setForm(form + 1))}>Clear</Button>
        </div>
      </form>

      <ErrorNote error={shown.error} />
      {shown.isPending && <Loading />}
      {q && hits.data && (hits.data.length ? <Hits hits={hits.data} /> : <Empty title="Nothing found">Try fewer words or clear a filter.</Empty>)}
      {!q && list.data && (list.data.total ? <Table invoices={list.data.items} /> : <Empty title="No invoice matches">Clear a filter, or upload a document.</Empty>)}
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
        <thead className="sticky top-0 z-10 bg-white shadow-[inset_0_-1px_var(--color-line)]">
          <tr className="text-left text-sm text-muted">
            <th className="px-4 py-2 font-normal">Number</th>
            <th className="hidden px-4 py-2 font-normal sm:table-cell">Supplier</th>
            <th className="hidden px-4 py-2 font-normal lg:table-cell">Customer</th>
            <th className="hidden px-4 py-2 font-normal md:table-cell">Date</th>
            <th className="px-4 py-2 text-right font-normal">Total</th>
            <th className="hidden px-4 py-2 font-normal xl:table-cell">Document</th>
            <th className="hidden px-4 py-2 font-normal sm:table-cell">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {invoices.map((invoice) => (
            <tr key={invoice.id} className="relative transition-colors hover:bg-desk">
              <td className="px-4 py-2.5 font-medium">
                <Link href={link(invoice)} className="after:absolute after:inset-0">
                  {invoice.invoice_number ?? "No number"}
                </Link>
                <span className="block text-sm font-normal text-muted sm:hidden">{[invoice.supplier_name, date(invoice.invoice_date)].filter(Boolean).join(", ")}</span>
              </td>
              <td className="hidden px-4 py-2.5 sm:table-cell">{invoice.supplier_name}</td>
              <td className="hidden px-4 py-2.5 lg:table-cell">{invoice.customer_name}</td>
              <td className="hidden px-4 py-2.5 whitespace-nowrap md:table-cell">{date(invoice.invoice_date)}</td>
              <td className="amount px-4 py-2.5 whitespace-nowrap">
                {money(invoice.total, invoice.currency)}
                <span className="mt-1 block font-sans sm:hidden">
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
  snippet.split(/⟦(.*?)⟧/).map((part, n) => (n % 2 ? <mark key={n} className="bg-canary">{part}</mark> : part));

const Hits = ({ hits }: { hits: Hit[] }) => (
  <ol aria-label="Results" className="scroller divide-y divide-line panel">
    {hits.map((hit) => (
      <li key={`${hit.document_id}-${hit.page}`}>
        <Link
          href={`/documents/${hit.document_id}?page=${hit.page}${hit.invoice_id ? `&invoice=${hit.invoice_id}` : ""}`}
          className="grid gap-x-6 gap-y-1 px-4 py-3 transition-colors hover:bg-desk md:grid-cols-[1fr_auto]"
        >
          <span className="font-medium">
            {hit.invoice_number ?? hit.document_name}
            {hit.supplier_name && <span className="font-normal text-muted">, {hit.supplier_name}</span>}
          </span>
          <span className="amount text-left md:text-right">{money(hit.total, hit.currency)}</span>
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
