import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileSpreadsheet, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "wouter";
import { client, isWorking, ok, pageImage, type Doc } from "../api";
import { count, duration, time } from "../format";
import { Button, Chip, Empty, ErrorNote, Loading, Pager, Tag } from "../ui";

const LIMIT = 25;
const ACCEPT = ".pdf,.jpg,.jpeg,.png,.tif,.tiff,.xlsx,.xls,.csv";
type Refusal = { name: string; reason: string };

/** Every cell stands for a share of the pages: outlined while waiting, grey once read, ink once extracted.
 * A finished strip shows in pink how much of the document still needs a person. */
export function PageStrip({ doc }: { doc: Doc }) {
  const pages = doc.page_count ?? 1;
  const cells = Math.min(pages, 40);
  const read = Math.round((doc.pages_read / pages) * cells);
  const extracted = doc.status === "done" ? cells : Math.floor((doc.sections_done / (doc.sections || 1)) * cells);
  const review = doc.status === "done" ? Math.ceil((Math.min(doc.issues, doc.invoices || 1) / (doc.invoices || 1)) * cells) : 0;
  return (
    <div
      className="flex h-4 w-full max-w-72 gap-px"
      role="progressbar"
      aria-label="Processing"
      aria-valuenow={Math.round((50 * (read + extracted)) / cells)}
    >
      {Array.from({ length: cells }, (_, n) => (
        <span
          key={n}
          className={`max-w-3 flex-1 transition-colors duration-300 ${
            doc.status === "failed" ? "bg-pink-ink" : n < review ? "bg-pink" : n < extracted ? "bg-ink" : n < read ? "bg-muted/45" : "border border-muted/45"
          }`}
        />
      ))}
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
const Thumb = ({ doc }: { doc: Doc }) => {
  const paged = doc.kind === "pdf" || doc.kind === "image";
  const more = (doc.page_count ?? 1) > 1;
  return (
    <span aria-hidden className={`grid h-12 w-10 place-items-center overflow-hidden rounded-xs bg-white outline outline-line ${more ? "shadow-[3px_3px_0_#fff,3px_3px_0_1px_var(--color-edge),0_8px_14px_-4px_rgb(22_35_63/0.4)]" : "shadow-panel"}`}>
      {paged && doc.page_count ? <img src={pageImage(doc.id, 1, 160)} alt="" loading="lazy" className="size-full object-cover object-top" /> : <FileSpreadsheet size={22} className="text-green" />}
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
      return refused;
    },
  });
  return { ...upload, sent };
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
      if (key === "status") now.delete("needs_review");
      if (key === "needs_review") now.delete("status");
      if (value) now.set(key, value);
      else now.delete(key);
      return now;
    }, { replace: true });

  return (
    <>
      {over && (
        <div className="pointer-events-none fixed inset-3 z-20 grid place-items-center rounded border-3 border-dashed border-ink bg-canary/90 text-3xl font-semibold">
          Drop to upload
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="text-2xl font-semibold">Documents</h1>
          <p className="text-muted">Drop files anywhere on this page.</p>
        </div>
        <label className="w-full sm:w-64">
          <span className="sr-only">Find by file name</span>
          <input type="search" className="input" placeholder="Find by file name" defaultValue={name} onChange={(e) => filter("name", e.target.value)} />
        </label>
        <label className="grow sm:grow-0">
          <span className="sr-only">Status</span>
          <select className="input" value={status} onChange={(e) => filter("status", e.target.value)}>
            <option value="">Any status</option>
            <option value="queued">Waiting</option>
            <option value="reading">Reading</option>
            <option value="extracting">Extracting</option>
            <option value="done">Finished</option>
            <option value="failed">Failed</option>
          </select>
        </label>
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
        <section role="status" className="mb-4 rounded bg-canary-soft p-4">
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
      {!!list.data && !!(list.data.to_check + list.data.failed) && (
        <div role="group" aria-label="Waiting for you" className="mb-3 flex flex-wrap gap-2">
          <Chip n={list.data.to_check} on={review} pick={() => filter("needs_review", review ? "" : "true")}>
            To check
          </Chip>
          <Chip n={list.data.failed} on={status === "failed"} pick={() => filter("status", status === "failed" ? "" : "failed")}>
            Failed
          </Chip>
        </div>
      )}
      {list.isPending && <Loading />}
      {list.data?.total === 0 &&
        (name || status || review ? (
          <Empty title="No document matches">Change the name or the filters.</Empty>
        ) : (
          <Empty title="Drop invoices anywhere on this page">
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
                  className="grid grid-cols-[auto_1fr_auto] items-center gap-x-4 gap-y-2 px-4 py-2.5 transition-colors hover:bg-desk md:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_7rem]"
                >
                  <Thumb doc={doc} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{doc.name}</span>
                    <span className="text-sm text-muted">
                      {doc.page_count ? `${count(doc.page_count, "page")}, ` : ""}
                      {time(doc.created_at)}
                    </span>
                  </span>
                  <span className="order-last col-span-3 space-y-1 text-sm md:order-none md:col-span-1">
                    <span className="block">{progress(doc)}</span>
                    <PageStrip doc={doc} />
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
