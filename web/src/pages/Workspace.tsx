import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, RotateCw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "wouter";
import { ApiError, client, isWorking, ok, type DocDetail, type HistoryEvent, type Invoice } from "../api";
import { count, label, time } from "../format";
import { Confirm, Export, tell, Tip } from "../popups";
import { Button, edge, ErrorNote, IssueNote, Loading, Money } from "../ui";
import { Editor } from "./Editor";
import { NotFound } from "./NotFound";
import { DocTag, Progress, progress } from "./Documents";
import { Viewer, type Spot } from "./Viewer";

const RAIL = 100;

function useInvoices(id: string, working: boolean, limit: number) {
  return useQuery({
    queryKey: ["invoices", { document_id: id, limit }],
    queryFn: () => ok(client.GET("/api/invoices", { params: { query: { document_id: id, limit } } })),
    placeholderData: (previous) => previous,
    refetchInterval: working && 2000,
  });
}

export function Workspace({ id, admin }: { id: string; admin: boolean }) {
  const [params, setParams] = useSearchParams();
  const [limit, setLimit] = useState(RAIL);
  const [waiting, setWaiting] = useState<Invoice | null>(null); // chosen while the open one has unsaved changes
  const [spot, setSpot] = useState<Spot | null>(null);
  const cache = useQueryClient();
  const doc = useQuery({
    queryKey: ["documents", id],
    queryFn: () => ok(client.GET("/api/documents/{document_id}", { params: { path: { document_id: id } } })),
    refetchInterval: ({ state }) => state.data && isWorking(state.data) && 1000,
  });
  const working = !!doc.data && isWorking(doc.data);
  const invoices = useInvoices(id, working, limit);
  const again = useMutation({
    mutationFn: () => ok(client.POST("/api/documents/{document_id}/reprocess", { params: { path: { document_id: id } } })),
    onSuccess: () => {
      tell("Processing again", "The file is read from the start.");
      return cache.invalidateQueries({ queryKey: ["documents"] });
    },
  });
  const [, go] = useLocation();
  const [leaving, setLeaving] = useState(false); // asked whether to delete the document
  const remove = useMutation({
    mutationFn: () => ok(client.DELETE("/api/documents/{document_id}", { params: { path: { document_id: id } } })),
    onSuccess: () => {
      cache.removeQueries({ type: "inactive" }); // or a list would show the document until it is read again
      tell("Document deleted", doc.data?.name);
      go("/documents", { replace: true });
    },
  });
  const status = doc.data?.status;
  useEffect(() => void cache.invalidateQueries({ queryKey: ["invoices"] }), [status, cache]);
  useEffect(() => {
    if (doc.data) document.title = `${doc.data.name} | Docket`;
  }, [doc.data?.name]);

  if (doc.error instanceof ApiError && [404, 422].includes(doc.error.status)) return <NotFound what="document" />;
  if (doc.error) return <ErrorNote error={doc.error} />;
  if (!doc.data) return <Loading />;
  const items = invoices.data?.items ?? [];
  const wanted = params.get("invoice");
  const invoice = items.find((i) => String(i.id) === wanted) ?? items.find((i) => i.needs_review) ?? items[0];
  const page = spot?.page ?? (Number(params.get("page")) || invoice?.first_page || 1);
  const open = (next: Invoice) => {
    setSpot(null);
    setParams({ invoice: String(next.id) }, { replace: true });
  };
  const following = items.find((i) => i.needs_review && i.id !== invoice?.id);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Link href="/documents" aria-label="All documents" className="grid size-11 place-items-center rounded-lg transition-colors hover:bg-white lg:size-9">
          <ArrowLeft size={20} aria-hidden />
        </Link>
        <h1 className="min-w-0 truncate text-2xl font-semibold tracking-tight">{doc.data.name}</h1>
        <DocTag doc={doc.data} />
        <span className="text-muted" aria-live="polite">
          {progress(doc.data)}
        </span>
        {working && <Progress doc={doc.data} />}
        <div className="ml-auto flex gap-2">
          <Export query={{ document_id: id }} disabled={working || !items.length} />
          <Button onClick={() => again.mutate()} disabled={working || again.isPending}>
            <RotateCw size={16} aria-hidden />
            Process again
          </Button>
          {admin && (
            <Tip text="Delete document">
              <Button aria-label="Delete document" className="px-3 text-pink-ink lg:px-2.5" onClick={() => setLeaving(true)} disabled={working || remove.isPending}>
                <Trash2 size={16} aria-hidden />
              </Button>
            </Tip>
          )}
        </div>
      </div>
      <div className="scroller mb-4 max-h-40 shrink-0 space-y-2 empty:hidden">
        <ErrorNote error={remove.error ?? again.error ?? invoices.error} />
        {doc.data.problems.map((issue, n) => (
          <IssueNote key={n} issue={issue} />
        ))}
      </div>

      <div
        className={`scroller grid auto-rows-max grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] pane:flex-1 lg:pane:items-stretch lg:pane:overflow-hidden ${items.length > 1 ? "lg:pane:grid-rows-[max-content_minmax(0,1fr)] xl:grid-cols-[14rem_minmax(0,1.05fr)_minmax(0,1fr)] xl:pane:grid-rows-[minmax(0,1fr)]" : "lg:pane:grid-rows-[minmax(0,1fr)]"}`}
      >
        {items.length > 1 && (
          <nav aria-label="Invoices in this document" className="scroller lg:col-span-2 xl:col-span-1">
            <ol className="flex gap-2 pb-1 xl:flex-col">
              {items.map((item) => (
                <li key={item.id} className="shrink-0">
                  <RailSlip invoice={item} current={item.id === invoice?.id} open={() => (document.querySelector("[data-unsaved]") ? setWaiting(item) : open(item))} />
                </li>
              ))}
              {(invoices.data?.total ?? 0) > items.length && (
                <Button className="shrink-0" onClick={() => setLimit(limit + RAIL)}>
                  Show more
                </Button>
              )}
            </ol>
          </nav>
        )}
        <div className="order-last lg:order-none">
          {doc.data.page_count && (
            <Viewer doc={doc.data} page={page} spot={spot} go={(n) => setSpot({ page: n, box: null })} />
          )}
        </div>
        <div className="space-y-5 lg:pane:scroller">
          {invoice && <Editor key={invoice.id} invoice={invoice} doc={doc.data} spot={spot} show={setSpot} next={following} open={open} />}
          <History doc={doc.data} />
        </div>
      </div>
      <Confirm open={!!waiting} close={() => setWaiting(null)} title="Leave without saving?" stay="Keep editing" action="Leave" act={() => waiting && open(waiting)}>
        The changes you made to this invoice will be lost.
      </Confirm>
      <Confirm open={leaving} close={() => setLeaving(false)} title="Delete this document?" stay="Keep it" action="Delete" act={() => remove.mutate()}>
        {doc.data.invoices
          ? `The file, ${count(doc.data.invoices, "invoice")} and every correction will be gone for good. Export them first if you still need them.`
          : "The file will be gone for good."}
      </Confirm>
    </>
  );
}

function RailSlip({ invoice, current, open }: { invoice: Invoice; current: boolean; open: () => void }) {
  return (
    <button
      type="button"
      onClick={open}
      aria-current={current || undefined}
      className={`w-52 rounded-lg border-l-4 px-3 py-2 text-left transition-colors xl:w-full ${edge(invoice)} ${current ? "bg-white shadow-panel inset-ring-2 inset-ring-ink" : "bg-white/70 hover:bg-white"}`}
    >
      <span className="flex items-center justify-between gap-2 font-medium">
        <span className="truncate">{invoice.invoice_number ?? "No number"}</span>
        {invoice.needs_review ? <span className="sr-only">Needs review</span> : <Check size={14} className="text-green" aria-label="Checked" />}
      </span>
      <span className="block truncate text-sm text-muted">{invoice.supplier_name ?? "No supplier"}</span>
      <span className="block text-right text-sm">
        <Money value={invoice.total} currency={invoice.currency} />
      </span>
    </button>
  );
}

const happened: Record<string, (event: HistoryEvent) => string> = {
  uploaded: () => "Uploaded",
  opened: ({ detail }) => `Opened, ${count(Number(detail.pages), "page")}`,
  split: ({ detail }) => `Split into ${count(Number(detail.sections), "part")}`,
  finished: ({ detail }) => `Finished with ${count(Number(detail.invoices), "invoice")}`,
  failed: ({ detail }) => `Failed: ${detail.reason}`,
  reprocessed: () => "Sent to be processed again",
  approved: () => "Approved",
};
const plain = (value: unknown) => (value == null ? "nothing" : Array.isArray(value) ? count(value.length, "line") : String(value));

function History({ doc }: { doc: DocDetail }) {
  const tokens = doc.usage.reduce((sum, { input_tokens, output_tokens }) => sum + input_tokens + output_tokens, 0);
  return (
    <details className="panel">
      <summary className="min-h-11 px-4 py-2.5 font-semibold">
        History
        {!!tokens && <span className="float-right font-normal text-muted">{count(tokens, "AI token")}</span>}
      </summary>
      <ol className="space-y-3 border-t border-line p-4">
        {doc.history.toReversed().map((event, n) => (
          <li key={n} className="grid grid-cols-[7.5rem_1fr] gap-3">
            <time dateTime={event.created_at} className="text-sm text-muted">
              {time(event.created_at)}
            </time>
            <div>
              {event.kind === "corrected"
                ? Object.entries(event.detail as Record<string, { from: unknown; to: unknown }>).map(([field, { from, to }]) => (
                    <p key={field}>
                      {label(field)} changed from <s className="text-muted">{plain(from)}</s> to <b className="font-medium">{plain(to)}</b>
                    </p>
                  ))
                : (happened[event.kind]?.(event) ?? label(event.kind))}
              {event.actor !== "system" && <p className="text-sm text-muted">{event.actor}</p>}
            </div>
          </li>
        ))}
      </ol>
      {doc.usage.map(({ model, input_tokens, output_tokens }) => (
        <p key={model} className="border-t border-line px-4 py-2.5 text-sm text-muted">
          <span className="font-mono">{model}</span> read {count(input_tokens, "token")} and wrote {output_tokens.toLocaleString("en")} to extract these invoices.
        </p>
      ))}
    </details>
  );
}
