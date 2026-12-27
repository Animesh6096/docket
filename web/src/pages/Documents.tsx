import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleX, FileSpreadsheet, FileStack, FileText, FileX, Highlighter, ReceiptText, SearchX, Upload, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "wouter";
import { client, isWorking, ok, pageImage, type Doc, type DocumentList } from "../api";
import { count, duration, time } from "../format";
import { Select, tell } from "../popups";
import { Button, Empty, ErrorNote, Loading, Pager, Tag } from "../ui";

const LIMIT = 25;
const ACCEPT = ".pdf,.jpg,.jpeg,.png,.tif,.tiff,.xlsx,.xls,.csv";
type Refusal = { name: string; reason: string };

/** Parts of a whole, side by side: [share from 0 to 1, colour]. */
const Bar = ({ parts, className = "" }: { parts: [number, string][]; className?: string }) => (
  <span className={`flex h-1.5 overflow-hidden rounded-full bg-desk inset-ring inset-ring-line ${className}`}>
    {parts.map(([share, color]) => (
      <span key={color} className={`transition-[width] duration-500 ease-out ${color}`} style={{ width: `${share * 100}%` }} />
    ))}
  </span>
);

/** While it works: ink for what is extracted, grey for what is read. Then green, with pink for what still needs a person. */
export function Progress({ doc }: { doc: Doc }) {
  const read = doc.pages_read / (doc.page_count || 1);
  const extracted = doc.status === "done" ? 1 : doc.sections_done / (doc.sections || 1);
  const review = Math.min(1, doc.issues / (doc.invoices || 1));
  return (
    <div role="progressbar" className="w-full max-w-56" aria-label="Processing" aria-valuenow={Math.round(50 * (read + extracted))}>
      <Bar
        parts={
          doc.status === "failed"
            ? [[1, "bg-pink-ink"]]
            : doc.status === "done"
              ? [[1 - review, "bg-green"], [review, "bg-pink"]]
              : [[extracted, "bg-ink"], [Math.max(0, read - extracted), "bg-muted/45"]]
        }
      />
    </div>
  );
}

export function progress(doc: Doc) {
  if (doc.status === "queued") return "Waiting";
  if (doc.status === "reading") return `Reading page ${Math.min(doc.pages_read + 1, doc.page_count ?? 1)} of ${doc.page_count}`;
  if (doc.status === "failed") return doc.error ?? "Failed";
  if (doc.status === "extracting") return doc.sections ? `Extracting ${doc.sections_done} of ${doc.sections}` : "Finding invoices";
  return `${count(doc.invoices, "invoice")} in ${duration(doc.created_at, doc.finished_at)}`;
}

export const DocTag = ({ doc }: { doc: Doc }) =>
  doc.status === "failed" ? (
    <Tag tone="bad">Failed</Tag>
  ) : isWorking(doc) ? (
    <Tag tone="quiet">Working</Tag>
  ) : doc.issues ? (
    <Tag tone="review">{doc.issues} to check</Tag>
  ) : (
    <Tag tone="good">Checked</Tag>
  );

/** The top of the first page, with more paper beneath it when there are more pages. */
export const Thumb = ({ doc }: { doc: Doc }) => {
  const paged = doc.kind === "pdf" || doc.kind === "image";
  const Icon = doc.status === "failed" ? FileX : paged ? FileText : FileSpreadsheet;
  const more = (doc.page_count ?? 1) > 1;
  return (
    <span aria-hidden className={`grid h-12 w-10 shrink-0 place-items-center overflow-hidden rounded-sm bg-white outline outline-line ${more ? "shadow-[3px_3px_0_#fff,3px_3px_0_1px_var(--color-edge),0_8px_14px_-4px_rgb(22_35_63/0.4)]" : "shadow-panel"}`}>
      {paged && doc.page_count ? <img src={pageImage(doc.id, 1, 160)} alt="" loading="lazy" className="size-full object-cover object-top" /> : <Icon size={22} className={doc.status === "failed" ? "text-pink-ink" : paged ? "text-muted" : "text-green"} />}
    </span>
  );
};

function useUpload() {
  const cache = useQueryClient();
  const [sent, setSent] = useState(0);
  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      setSent(0);
      const waiting = [...files];
      const refused: Refusal[] = [];
      const send = async () => {
        for (let file = waiting.shift(); file; file = waiting.shift()) {
          const form = new FormData();
          form.append("files", file);
          const name = file.name;
          await ok(client.POST("/api/documents", { body: form as never }))
            .then(([result]) => {
              if (result?.error) refused.push({ name, reason: result.error });
              if (result?.already_known) refused.push({ name, reason: "Already here, so it was not processed again." });
            })
            .catch((error: Error) => refused.push({ name, reason: error.message }));
          setSent((n) => n + 1);
          void cache.invalidateQueries({ queryKey: ["documents"] });
        }
      };
      await Promise.all([send(), send(), send(), send()]);
      const added = files.length - refused.length;
      if (added) tell(`${count(added, "file")} added`);
      return refused;
    },
  });
  return { ...upload, sent };
}

type TileProps = { icon: LucideIcon; name: string; n?: number; tone?: string; children: ReactNode };
const Tile = ({ icon: Icon, name, n, tone = "bg-desk", children }: TileProps) => (
  <>
    <span className="flex items-center justify-between gap-2">
      {name}
      <span className={`grid size-8 place-items-center rounded-lg transition-colors max-sm:hidden ${tone}`}>
        <Icon size={17} aria-hidden />
      </span>
    </span>
    <span className="block text-3xl leading-tight font-semibold tracking-tight tabular-nums">{n?.toLocaleString("en") ?? "\u2007"}</span>
    <span className="mt-1 block text-sm text-muted">{children}</span>
  </>
);
const tile = "block px-4 py-3 text-left transition duration-150 hover:border-muted active:scale-[0.98] aria-pressed:border-ink aria-pressed:inset-ring aria-pressed:inset-ring-ink panel";

/** What is in the house and what waits for a person. A tile narrows the list below it. */
function Tiles({ list, filter }: { list?: DocumentList; filter: { review: boolean; failed: boolean; set: (key: "needs_review" | "status" | "", value: string) => void } }) {
  const total = (needs_review?: true) => () => ok(client.GET("/api/invoices", { params: { query: { needs_review, limit: 1 } } }));
  const every = useQuery({ queryKey: ["documents", "count"], queryFn: () => ok(client.GET("/api/documents", { params: { query: { limit: 1 } } })) });
  const invoices = useQuery({ queryKey: ["invoices", "count"], queryFn: total() }).data?.total;
  const waiting = useQuery({ queryKey: ["invoices", "waiting"], queryFn: total(true) }).data?.total;
  const cache = useQueryClient();
  const working = list?.items.filter(isWorking).length ?? 0;
  const settled = `${list?.to_check} ${list?.failed} ${working}`;
  useEffect(() => void ["count", "waiting"].map((key) => cache.invalidateQueries({ queryKey: ["invoices", key] })), [settled, cache]);
  const { review, failed, set } = filter;
  return (
    <div role="group" aria-label="Summary" className="mb-5 grid shrink-0 grid-cols-2 gap-3 lg:grid-cols-4">
      <button type="button" aria-pressed={!review && !failed} onClick={() => set("", "")} className={tile}>
        <Tile icon={FileStack} name="All documents" n={every.data?.total}>
          {working ? `${working} being read` : "All read"}
        </Tile>
      </button>
      <Link href="/invoices" className={tile}>
        <Tile icon={ReceiptText} name="Invoices found" n={invoices}>
          <Bar className="my-1.5 w-full" parts={invoices ? [[1 - (waiting ?? 0) / invoices, "bg-green"], [(waiting ?? 0) / invoices, "bg-pink"]] : []} />
          <span className="sr-only">{waiting} need review</span>
        </Tile>
      </Link>
      <button type="button" aria-pressed={review} onClick={() => set("needs_review", review ? "" : "true")} className={tile}>
        <Tile icon={Highlighter} name="To check" n={list?.to_check} tone={list?.to_check ? "bg-pink" : undefined}>
          {list?.to_check ? "Waiting for you" : "Nothing waits"}
        </Tile>
      </button>
      <button type="button" aria-pressed={failed} onClick={() => set("status", failed ? "" : "failed")} className={tile}>
        <Tile icon={CircleX} name="Failed" n={list?.failed} tone={list?.failed ? "bg-pink-soft text-pink-ink" : undefined}>
          {list?.failed ? "Could not be opened" : "Every file opened"}
        </Tile>
      </button>
    </div>
  );
}

export function Documents() {
  const [params, setParams] = useSearchParams();
  const name = params.get("name") ?? "";
  const status = params.get("status") ?? "";
  const review = params.get("needs_review") === "true";
  const offset = Number(params.get("offset") ?? 0);
  const upload = useUpload();
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const send = (files: FileList | null) => files?.length && upload.mutate([...files]);
  const list = useQuery({
    queryKey: ["documents", { name, status, review, offset }],
    queryFn: () =>
      ok(client.GET("/api/documents", { params: { query: { name, status: (status || undefined) as Doc["status"], needs_review: review, offset, limit: LIMIT } } })),
    placeholderData: (previous) => previous,
    refetchInterval: ({ state }) => (state.data?.items.some(isWorking) ? 1200 : 10_000),
  });

  useEffect(() => {
    document.title = "Documents | Docket";
    const drag = (event: DragEvent) => {
      event.preventDefault();
      setOver(event.type === "dragover");
      if (event.type === "drop") send(event.dataTransfer?.files ?? null);
    };
    const leave = (event: DragEvent) => !event.relatedTarget && setOver(false);
    addEventListener("dragover", drag);
    addEventListener("drop", drag);
    addEventListener("dragleave", leave);
    return () => {
      removeEventListener("dragover", drag);
      removeEventListener("drop", drag);
      removeEventListener("dragleave", leave);
    };
  }, []);

  const filter = (key: string, value: string) =>
    setParams((now) => {
      now.delete("offset");
      if (key !== "needs_review" && key !== "name" && key !== "offset") now.delete("needs_review");
      if (key !== "status" && key !== "name" && key !== "offset") now.delete("status");
      if (value) now.set(key, value);
      else now.delete(key);
      return now;
    }, { replace: true });

  return (
    <>
      {over && (
        <div className="pointer-events-none fixed inset-3 z-20 grid place-content-center justify-items-center gap-4 rounded-2xl border-3 border-dashed border-ink bg-canary/90 text-3xl font-semibold backdrop-blur-sm">
          <Upload size={48} aria-hidden />
          Drop to upload
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="text-3xl font-semibold tracking-tight">Documents</h1>
          <p className="text-muted">Drop files anywhere on this page.</p>
        </div>
        <label className="w-full sm:w-64">
          <span className="sr-only">Find by file name</span>
          <input type="search" className="input" placeholder="Find by file name" defaultValue={name} onChange={(e) => filter("name", e.target.value)} />
        </label>
        <div className="grow sm:w-40 sm:grow-0">
          <Select
            label="Status"
            value={status}
            pick={(value) => filter("status", value)}
            options={{ "": "Any status", queued: "Waiting", reading: "Reading", extracting: "Extracting", done: "Finished", failed: "Failed" }}
          />
        </div>
        <Button look="primary" onClick={() => picker.current?.click()} disabled={upload.isPending}>
          <Upload size={18} aria-hidden />
          {upload.isPending ? `Sent ${upload.sent} of ${upload.variables.length}` : "Upload files"}
        </Button>
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          accept={ACCEPT}
          onChange={(e) => {
            send(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {!!upload.data?.length && (
        <section role="status" className="mb-4 rounded-xl border border-canary bg-canary-soft p-4">
          <h2 className="font-semibold">{count(upload.data.length, "file")} not added</h2>
          <ul className="mt-1 max-h-40 overflow-auto">
            {upload.data.map(({ name, reason }, n) => (
              <li key={n}>
                <span className="font-medium">{name}</span>: {reason}
              </li>
            ))}
          </ul>
        </section>
      )}
      <ErrorNote error={list.error} />
      <Tiles list={list.data} filter={{ review, failed: status === "failed", set: filter }} />
      {list.isPending && <Loading rows={7} />}
      {list.data?.total === 0 &&
        (name || status || review ? (
          <Empty icon={SearchX} title="No document matches">Change the name or the filters.</Empty>
        ) : (
          <Empty icon={Upload} title="Drop invoices anywhere on this page">
            PDF, JPG, PNG, TIFF, XLSX, XLS or CSV, up to 500 MB each. A PDF may hold many invoices.
          </Empty>
        ))}
      {!!list.data?.total && (
        <ul aria-label="Documents" className="scroller divide-y divide-line panel">
          {list.data.items.map((doc) => {
            return (
              <li key={doc.id}>
                <Link
                  href={`/documents/${doc.id}`}
                  className="grid grid-cols-[auto_1fr_auto] items-center gap-x-4 gap-y-2 px-4 py-2.5 transition-colors hover:bg-desk/70 md:grid-cols-[auto_minmax(0,1.4fr)_minmax(0,1fr)_7rem]"
                >
                  <Thumb doc={doc} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{doc.name}</span>
                    <span className="text-sm text-muted">
                      {doc.page_count ? `${count(doc.page_count, "page")}, ` : ""}
                      {time(doc.created_at)}
                    </span>
                  </span>
                  <span className="order-last col-span-3 space-y-1.5 text-sm md:order-none md:col-span-1">
                    <span className="block">{progress(doc)}</span>
                    <Progress doc={doc} />
                  </span>
                  <span className="justify-self-end">
                    <DocTag doc={doc} />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <Pager total={list.data?.total ?? 0} limit={LIMIT} offset={offset} go={(n) => filter("offset", n ? String(n) : "")} />
    </>
  );
}
