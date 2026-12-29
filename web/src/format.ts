const number = new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 20 });
const lakh = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 20 }); // 12,34,567.00
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const recent = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const full = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

/** Amounts arrive as decimal strings and are formatted as such, so no digit passes through a float. */
export const amount = (value: string, currency?: string | null) => (currency === "BDT" || currency === "INR" ? lakh : number).format(value as `${number}`);
export const money = (value: string | null | undefined, currency?: string | null) =>
  value == null ? "" : `${amount(value, currency)}${currency ? ` ${currency}` : ""}`;
export const date = (value: string | null | undefined) => (value ? day.format(new Date(value)) : "");
export const time = (value: string) => recent.format(new Date(value));
/** With the year, for what is kept for long. */
export const moment = (value: string) => full.format(new Date(value));
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
export const label = (field: string) => field.charAt(0).toUpperCase() + field.slice(1).replaceAll("_", " ");

export function duration(from: string, to: string | null) {
  const seconds = Math.max(0, Math.round((new Date(to ?? Date.now()).getTime() - new Date(from).getTime()) / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}
