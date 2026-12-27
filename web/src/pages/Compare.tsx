import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, FileQuestion, GitCompareArrows } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "wouter";
import { client, ok, type Doc, type Pair } from "../api";
import { count, date, label, money } from "../format";
import { Finder, Tip } from "../popups";
import { Button, Chip, Empty, ErrorNote, Loading, Tag, type Tone } from "../ui";
import { Thumb } from "./Documents";

const results: Record<Pair["result"], { name: string; tone: Tone }> = {
  differs: { name: "Differs", tone: "bad" },
  left_only: { name: "Only in first", tone: "look" },
  right_only: { name: "Only in second", tone: "look" },
  match: { name: "Match", tone: "good" },
};
const COLUMNS = "md:grid-cols-[9rem_1fr_1fr_1.4fr]";
const amounts = new Set(["subtotal", "tax", "total"]);

export function Compare() {
  const [params, setParams] = useSearchParams();
  const left = params.get("left") ?? "";
  const right = params.get("right") ?? "";
  const only = params.get("only") as Pair["result"] | null;
  useEffect(() => void (document.title = "Compare | Docket"), []);
  const pairs = useQuery({
    queryKey: ["compare", left, right],
    queryFn: () => ok(client.GET("/api/compare", { params: { query: { left, right } } })),
    enabled: !!left && !!right && left !== right,
  });
  const names = { left: useDocument(left).data?.name, right: useDocument(right).data?.name };
  const set = (key: string, value: string) =>
    setParams((now) => {
      if (value) now.set(key, value);
      else now.delete(key);
      if (key !== "only") now.delete("only");
      return now;
    });
  const link = (key: "left" | "right", pair: Pair) => {
    const invoice = pair[key];
    return (
      invoice && (
        <Link href={`/documents/${key === "left" ? left : right}?invoice=${invoice.id}`} className="block hover:underline">
          <span className="block truncate text-sm text-muted md:hidden">{names[key]}</span>
          <span className="font-medium">{invoice.invoice_number ?? "No number"}</span>
          <span className="block text-sm text-muted">{invoice.supplier_name}</span>
          <span className="font-mono text-sm">{money(invoice.total, invoice.currency)}</span>
        </Link>
      )
    );
  };

  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">Compare two documents</h1>
      <p className="mt-1 mb-4 text-muted">Any two types: a PDF against a PDF, or a stack of scans against an Excel ledger.</p>
      <div className="mb-5 grid shrink-0 items-center gap-1 panel p-1.5 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <Picker title="First document" value={left} pick={(id) => set("left", id)} />
        <Tip text="Swap the two">
          <Button aria-label="Swap the two documents" className="justify-self-center rounded-full! px-0! max-md:rotate-90 size-11 lg:size-9" disabled={!left && !right} onClick={() => setParams({ left: right, right: left })}>
            <ArrowLeftRight size={16} aria-hidden />
          </Button>
        </Tip>
        <Picker title="Second document" value={right} pick={(id) => set("right", id)} />
      </div>
      <ErrorNote error={pairs.error} />
      {(!left || !right || left === right) && <Empty icon={GitCompareArrows} title="Choose two different documents">Invoices are matched by number, then by supplier, date and total.</Empty>}
      {pairs.isLoading && <Loading rows={6} />}
      {pairs.data && (
        <>
          <div role="group" aria-label="Show results" className="mb-3 flex flex-wrap gap-2">
            {(Object.keys(results) as Pair["result"][]).map((result) => (
              <Chip key={result} n={pairs.data.filter((p) => p.result === result).length} on={only === result} pick={() => set("only", only === result ? "" : result)}>
                {results[result].name}
              </Chip>
            ))}
          </div>
          <div className="scroller panel">
            <div aria-hidden className={`sticky top-0 z-10 hidden gap-3 border-b border-line bg-head px-4 py-2.5 text-sm text-muted md:grid ${COLUMNS}`}>
              <span>Result</span>
              <span className="truncate">First: {names.left}</span>
              <span className="truncate">Second: {names.right}</span>
              <span className="grid grid-cols-2 gap-3 px-2">
                <span>In first</span>
                <span>In second</span>
              </span>
            </div>
            <ul aria-label="Results" className="divide-y divide-line">
            {pairs.data
              .filter((pair) => !only || pair.result === only)
              .map((pair, n) => (
                <li key={n} className={`grid gap-3 px-4 py-3 ${COLUMNS}`}>
                  <span>
                    <Tag tone={results[pair.result].tone}>{results[pair.result].name}</Tag>
                  </span>
                  <div className={pair.left ? "" : "hidden md:block"}>{link("left", pair)}</div>
                  <div className={pair.right ? "" : "hidden md:block"}>{link("right", pair)}</div>
                  <dl className="space-y-1">
                    {pair.differences?.map(({ field, left, right }) => {
                      const show = (value: string | null) => (value == null ? "nothing" : amounts.has(field) ? money(value) : field === "invoice_date" ? date(value) : value);
                      return (
                        <div key={field} className="rounded-md bg-pink-soft px-2.5 py-1.5">
                          <dt className="text-sm text-pink-ink">{label(field)}</dt>
                          <dd className="grid grid-cols-2 gap-3 font-mono text-sm break-words">
                            <span>{show(left)}</span>
                            <span>{show(right)}</span>
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </>
  );
}

const useDocument = (id: string) =>
  useQuery({
    queryKey: ["documents", id],
    queryFn: () => ok(client.GET("/api/documents/{document_id}", { params: { path: { document_id: id } } })),
    enabled: !!id,
  });

const about = (doc: Doc) => `${count(doc.invoices, "invoice")} on ${count(doc.page_count ?? 0, "page")}`;

function Picker({ title, value, pick }: { title: string; value: string; pick: (id: string) => void }) {
  const [name, setName] = useState("");
  const found = useQuery({
    queryKey: ["documents", "finished", name],
    queryFn: () => ok(client.GET("/api/documents", { params: { query: { status: "done", name, limit: 50 } } })),
    placeholderData: (previous) => previous,
  });
  const row = (doc: Doc) => (
    <>
      <Thumb doc={doc} />
      <span className="min-w-0">
        <span className="block truncate font-medium">{doc.name}</span>
        <span className="block truncate text-sm text-muted">{about(doc)}</span>
      </span>
    </>
  );
  const chosen = useDocument(value).data;
  return (
    <Finder label={`${title}: ${chosen?.name ?? "not chosen"}`} find={`Find ${title.toLowerCase()} by name`} items={found.data?.items ?? []} name={(doc) => doc.name} type={setName} pick={(doc) => pick(doc.id)} row={row}>
      {chosen ? (
        row(chosen)
      ) : (
        <>
          <span aria-hidden className="grid h-12 w-10 shrink-0 place-items-center rounded-sm border border-dashed border-edge text-muted">
            <FileQuestion size={20} />
          </span>
          <span className="min-w-0">
            <span className="block font-medium">Choose a document</span>
            <span className="block text-sm text-muted">{title}</span>
          </span>
        </>
      )}
    </Finder>
  );
}
