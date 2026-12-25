import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "wouter";
import { client, ok, type Pair } from "../api";
import { count, label, money } from "../format";
import { Empty, ErrorNote, Loading, Tag, type Tone } from "../ui";

const results: Record<Pair["result"], { name: string; tone: Tone }> = {
  differs: { name: "Differs", tone: "bad" },
  left_only: { name: "Only in first", tone: "look" },
  right_only: { name: "Only in second", tone: "look" },
  match: { name: "Match", tone: "good" },
};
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
          <span className="font-medium">{invoice.invoice_number ?? "No number"}</span>
          <span className="block text-sm text-muted">{invoice.supplier_name}</span>
          <span className="font-mono text-sm">{money(invoice.total, invoice.currency)}</span>
        </Link>
      )
    );
  };

  return (
    <>
      <h1 className="text-2xl font-semibold">Compare two documents</h1>
      <p className="mt-1 mb-4 text-muted">Any two types: a PDF against a PDF, or a stack of scans against an Excel ledger.</p>
      <div className="mb-5 flex flex-col gap-4 rounded border border-line bg-white p-4 md:flex-row">
        <Picker title="First" value={left} pick={(id) => set("left", id)} />
        <Picker title="Second" value={right} pick={(id) => set("right", id)} />
      </div>
      <ErrorNote error={pairs.error} />
      {(!left || !right || left === right) && <Empty title="Choose two different documents">Invoices are matched by number, then by supplier, date and total.</Empty>}
      {pairs.isLoading && <Loading />}
      {pairs.data && (
        <>
          <div role="group" aria-label="Show results" className="mb-3 flex flex-wrap gap-2">
            {(Object.keys(results) as Pair["result"][]).map((result) => (
              <button
                key={result}
                type="button"
                aria-pressed={only === result}
                onClick={() => set("only", only === result ? "" : result)}
                className={`flex min-h-11 items-center gap-2 rounded border bg-white px-3 ${only === result ? "border-ink" : "border-line hover:border-muted"}`}
              >
                <span className="font-mono text-lg">{pairs.data.filter((p) => p.result === result).length}</span>
                {results[result].name}
              </button>
            ))}
          </div>
          <ul className="divide-y divide-line rounded border border-line bg-white">
            {pairs.data
              .filter((pair) => !only || pair.result === only)
              .map((pair, n) => (
                <li key={n} className="grid gap-3 px-4 py-3 md:grid-cols-[9rem_1fr_1fr_1.4fr]">
                  <span>
                    <Tag tone={results[pair.result].tone}>{results[pair.result].name}</Tag>
                  </span>
                  <div className={pair.left ? "" : "hidden md:block"}>{link("left", pair)}</div>
                  <div className={pair.right ? "" : "hidden md:block"}>{link("right", pair)}</div>
                  <dl className="space-y-1">
                    {pair.differences?.map(({ field, left, right }) => {
                      const show = (value: string | null) => (value == null ? "nothing" : amounts.has(field) ? money(value) : value);
                      return (
                        <div key={field} className="rounded-sm bg-pink-soft px-2 py-1">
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
        </>
      )}
    </>
  );
}

function Picker({ title, value, pick }: { title: string; value: string; pick: (id: string) => void }) {
  const [name, setName] = useState("");
  const found = useQuery({
    queryKey: ["documents", "finished", name],
    queryFn: () => ok(client.GET("/api/documents", { params: { query: { status: "done", name, limit: 50 } } })),
    placeholderData: (previous) => previous,
  });
  const chosen = useQuery({
    queryKey: ["documents", value],
    queryFn: () => ok(client.GET("/api/documents/{document_id}", { params: { path: { document_id: value } } })),
    enabled: !!value,
  });
  const others = found.data?.items.filter((doc) => doc.id !== value) ?? [];
  return (
    <fieldset className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[1fr_1.5fr]">
      <legend className="mb-1 font-medium">{title}</legend>
      <input
        type="search"
        aria-label={`Find ${title.toLowerCase()} document by name`}
        placeholder="Find by file name"
        className="input"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <select aria-label={`${title} document`} className="input" value={value} onChange={(e) => pick(e.target.value)}>
        <option value="">Choose a document</option>
        {[...(chosen.data ? [chosen.data] : []), ...others].map((doc) => (
          <option key={doc.id} value={doc.id}>
            {doc.name} ({count(doc.invoices, "invoice")})
          </option>
        ))}
      </select>
    </fieldset>
  );
}
