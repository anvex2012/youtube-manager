const n = new Intl.NumberFormat("it-IT", { useGrouping: "always" });
const compactN = new Intl.NumberFormat("it-IT", { notation: "compact", maximumFractionDigits: 1 });
const dayFmt = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });
const dateFmt = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", year: "numeric" });
const timeFmt = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const rel = new Intl.RelativeTimeFormat("it-IT", { numeric: "auto" });

export const num = (v: number) => n.format(v);
export const compact = (v: number) => (Math.abs(v) < 10_000 ? n.format(v) : compactN.format(v));
export const day = (iso: string) => dayFmt.format(new Date(iso + "T00:00:00Z"));
export const date = (iso: string) => dateFmt.format(new Date(iso));
export const dateTime = (iso: string) => timeFmt.format(new Date(iso));
export const duration = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
export const fileSize = (b: number) => (b < 1e6 ? `${Math.ceil(b / 1e3)} kB` : `${new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 }).format(b / 1e6)} MB`);
export function ago(iso: string): string {
  const min = Math.round((new Date(iso).getTime() - Date.now()) / 60_000);
  if (min > -1) return "adesso";
  return min > -60 ? rel.format(min, "minute") : min > -1440 ? rel.format(Math.round(min / 60), "hour") : rel.format(Math.round(min / 1440), "day");
}
export const message = (e: unknown) => (e instanceof Error ? e.message : typeof e === "string" ? e : "Qualcosa è andato storto.");
