import createClient from "openapi-fetch";
import type { components, paths } from "./schema";

type Schemas = components["schemas"];
export type Doc = Schemas["DocumentOut"];
export type DocumentList = Schemas["DocumentList"];
export type DocDetail = Schemas["DocumentDetail"];
export type Invoice = Schemas["InvoiceOut"];
export type Change = Schemas["InvoiceChange"];
export type LineItem = Schemas["LineItem-Input"];
export type Issue = Schemas["IssueOut"];
export type HistoryEvent = Schemas["EventOut"];
export type Pair = Schemas["Pair"];
export type Hit = Schemas["Hit"];
export type Me = Schemas["Me"];
export type Person = Schemas["Person"];
export type Box = [number, number, number, number];
export type Proof = { text?: string; page: number; box: Box | null; corrected?: boolean };

export const client = createClient<paths>();

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Unwrap a call: the data, or an ApiError whose message can be shown as it is. */
export async function ok<T>(call: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  const { data, error, response } = await call;
  if (response.ok) return data as T;
  const detail = (error as { detail?: string | { msg: string }[] } | undefined)?.detail;
  const message = typeof detail === "string" ? detail : detail?.map((d) => d.msg).join(". ");
  throw new ApiError(response.status, message ?? "The server did not answer. Try again.");
}

export const isWorking = (doc: Doc) => doc.status !== "done" && doc.status !== "failed";
export const pageImage = (id: string, page: number, width = 1400) => `/api/documents/${id}/pages/${page}/image?width=${width}`;

/** Where a value was printed, or null when nothing was found or a person typed it. */
export function proofOf(invoice: Invoice, field: string, line?: number): Proof | null {
  const found = invoice.evidence[field] as Proof | Proof[] | undefined;
  const proof = Array.isArray(found) ? found[line ?? 0] : found;
  return proof?.page ? proof : null;
}
