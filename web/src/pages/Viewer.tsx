import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { client, ok, pageImage, type Box, type Doc } from "../api";
import { Tip } from "../popups";
import { Button, ErrorNote, Loading } from "../ui";

export type Spot = { page: number; box: Box | null };
type Props = { doc: Doc; page: number; spot: Spot | null; go: (page: number) => void };
const isSheet = (doc: Doc) => doc.kind === "sheet" || doc.kind === "csv";

/** The document itself. A highlighter mark travels to wherever the active value was printed. */
export function Viewer({ doc, page, spot, go }: Props) {
  const [zoom, setZoom] = useState(1);
  const last = doc.page_count ?? 1;
  const sheet = isSheet(doc);
  return (
    <section aria-label="Page viewer" className="flex flex-col overflow-hidden panel lg:pane:h-full">
      <div className="flex items-center gap-1 border-b border-line bg-head p-1.5">
        <Tip text="Previous page">
          <Button aria-label="Previous page" look="ghost" className="px-2.5" disabled={page <= 1} onClick={() => go(page - 1)}>
            <ChevronLeft size={18} aria-hidden />
          </Button>
        </Tip>
        <form key={page} action={(form) => go(Math.min(last, Math.max(1, Number(form.get("page")) || 1)))}>
          <label className="flex items-center gap-2 whitespace-nowrap">
            Page
            <input name="page" inputMode="numeric" defaultValue={page} className="input w-16 text-center" />
            of {last}
          </label>
        </form>
        <Tip text="Next page">
          <Button aria-label="Next page" look="ghost" className="px-2.5" disabled={page >= last} onClick={() => go(page + 1)}>
            <ChevronRight size={18} aria-hidden />
          </Button>
        </Tip>
        {!sheet && (
          <Button look="ghost" className="ml-auto px-2.5" aria-pressed={zoom > 1} onClick={() => setZoom(zoom > 1 ? 1 : 1.8)}>
            {zoom > 1 ? <ZoomOut size={18} aria-hidden /> : <ZoomIn size={18} aria-hidden />}
            {zoom > 1 ? "Fit" : "Zoom"}
          </Button>
        )}
      </div>
      {sheet ? <Sheet doc={doc} page={page} box={spot?.box} /> : <Paper key={page} doc={doc} page={page} box={spot?.box} zoom={zoom} />}
    </section>
  );
}

function Paper({ doc, page, box, zoom }: { doc: Doc; page: number; box?: Box | null; zoom: number }) {
  const [shown, setShown] = useState<"loading" | "ready" | "failed">("loading");
  const frame = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!box || !frame.current || !paper.current) return;
    const { clientWidth, clientHeight } = frame.current;
    frame.current.scrollTo({
      left: box[0] * paper.current.offsetWidth - clientWidth / 3,
      top: box[1] * paper.current.offsetHeight - clientHeight / 3,
      behavior: "smooth",
    });
  }, [box, zoom, shown]);
  return (
    <div ref={frame} tabIndex={0} aria-label="Page, scrollable" className="scroller h-[70dvh] bg-desk p-3 lg:pane:h-auto lg:pane:flex-1">
      <div ref={paper} className="relative bg-white shadow-paper transition-[width] duration-200" style={{ width: `${zoom * 100}%` }}>
        {shown === "loading" && <Loading />}
        {shown === "failed" ? (
          <p className="p-12 text-center text-muted">This page cannot be shown.</p>
        ) : (
          <img
            src={pageImage(doc.id, page)}
            alt={`Page ${page} of ${doc.name}`}
            className={`w-full ${shown === "loading" ? "absolute opacity-0" : ""}`}
            onLoad={() => setShown("ready")}
            onError={() => setShown("failed")}
          />
        )}
        {box && shown === "ready" && (
          <span
            data-testid="highlight"
            className="pointer-events-none absolute rounded-sm bg-canary mix-blend-multiply outline-2 outline-ink/60 transition-all duration-200"
            style={{
              left: `calc(${box[0] * 100}% - 4px)`,
              top: `calc(${box[1] * 100}% - 3px)`,
              width: `calc(${(box[2] - box[0]) * 100}% + 8px)`,
              height: `calc(${(box[3] - box[1]) * 100}% + 6px)`,
            }}
          />
        )}
      </div>
    </div>
  );
}

function Sheet({ doc, page, box }: { doc: Doc; page: number; box?: Box | null }) {
  const mark = useRef<HTMLTableCellElement>(null);
  const { data, error } = useQuery({
    queryKey: ["page", doc.id, page],
    queryFn: () => ok(client.GET("/api/documents/{document_id}/pages/{number}", { params: { path: { document_id: doc.id, number: page } } })),
    staleTime: Infinity,
  });
  useEffect(() => void mark.current?.scrollIntoView({ block: "nearest", inline: "nearest" }), [box, data]);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Loading />;
  const cells = new Map(data.spans.map(([text, x, y]) => [`${x},${y}`, text]));
  const columns = Math.max(0, ...data.spans.map(([, , , right]) => Number(right)));
  const rows = Math.max(0, ...data.spans.map(([, , , , bottom]) => Number(bottom)));
  return (
    <div tabIndex={0} aria-label="Sheet, scrollable" className="scroller h-[70dvh] lg:pane:h-auto lg:pane:flex-1">
      {data.sheet && <p className="sticky left-0 px-3 py-2 font-medium">{data.sheet}</p>}
      <table className="border-collapse text-sm">
        <tbody>
          {Array.from({ length: rows }, (_, y) => (
            <tr key={y}>
              <th scope="row" className="sticky left-0 border border-line bg-desk px-2 text-right font-normal text-muted">
                {y + 1}
              </th>
              {Array.from({ length: columns }, (_, x) => {
                const marked = !!box && x >= box[0] && x < box[2] && y >= box[1] && y < box[3];
                return (
                  <td key={x} ref={marked ? mark : undefined} className={`border border-line px-2 py-1 whitespace-nowrap ${marked ? "bg-canary" : ""}`}>
                    {cells.get(`${x},${y}`)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The printed value itself, cut out of the page, so it can be compared with the typed one at a glance. */
export function Clip({ doc, spot }: { doc: Doc; spot: Spot }) {
  const [ratio, setRatio] = useState(0);
  if (!spot.box || isSheet(doc)) return null;
  const [x0, y0, x1, y1] = spot.box;
  const pad = (y1 - y0) * 0.35;
  const top = Math.max(0, y0 - pad);
  const natural = 26 / (y1 - y0 + 2 * pad);
  const height = Math.min(natural, 160 / ((x1 - x0 + 0.012) * (ratio || 1)));
  const width = (x1 - x0 + 0.012) * height * ratio;
  return (
    <span className="block overflow-hidden" style={{ width, height: (26 * height) / natural }}>
      <img
        src={pageImage(doc.id, spot.page)}
        alt=""
        loading="lazy"
        onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => setRatio(naturalWidth / naturalHeight)}
        className="max-w-none"
        style={{ height, transform: `translate(${-(x0 - 0.006) * 100}%, ${-top * 100}%)` }}
      />
    </span>
  );
}
