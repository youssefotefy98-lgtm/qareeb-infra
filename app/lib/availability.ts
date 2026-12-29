// Shared helpers for nurse availability (nurse calendar + admin team view).
import { localeOf, pageLang, tr } from "@/lib/i18n";
export type Slot = "morning" | "evening" | "night";
export type Avail = { day: string; quick: boolean; quick_slots: Slot[]; shift_12: boolean; shift_24: boolean; custom: string[]; shift_12_part: Part };
/** a 12 hour shift: any, by day only or by night only */
export type Part = "any" | "day" | "night";
export const AVAIL_COLUMNS = "day, quick, quick_slots, custom, shift_12, shift_12_part, shift_24";

export const SLOTS: { key: Slot; label: string; hours: string; icon: string }[] = [
  { key: "morning", label: "صباحي", hours: "8ص – 2م", icon: "☀️" },
  { key: "evening", label: "مسائي", hours: "2م – 10م", icon: "🌇" },
  { key: "night", label: "ليلي", hours: "10م – 8ص", icon: "🌙" },
];

// Saturday first, the usual week in Egypt
export const WEEKDAYS = ["سبت", "أحد", "اتنين", "تلات", "أربع", "خميس", "جمعة"];

export const emptyDay = (day: string): Avail => ({ day, quick: false, quick_slots: [], shift_12: false, shift_24: false, custom: [], shift_12_part: "any" });
export const isOff = (d?: Avail | null) => !d || (!d.quick && !d.shift_12 && !d.shift_24);

/** Today in Cairo as YYYY-MM-DD */
export function cairoToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
}
export function addDays(iso: string, n: number): string {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** 0 = Saturday … 6 = Friday */
export function weekCol(iso: string): number {
  return (new Date(iso + "T12:00:00Z").getUTCDay() + 1) % 7;
}
export function monthDays(year: number, month: number): string[] {
  const n = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${year}-${String(month).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`);
}
export function lastDayOfNextMonth(today: string): string {
  const [y, m] = today.split("-").map(Number);
  const d = new Date(Date.UTC(y, m + 1, 0)); // day 0 of month m+2 = last day of m+1
  return d.toISOString().slice(0, 10);
}
export function monthTitle(year: number, month: number): string {
  return new Date(Date.UTC(year, month - 1, 15)).toLocaleDateString(localeOf(pageLang()), { month: "long", year: "numeric", timeZone: "UTC" });
}
export function dayTitle(iso: string, today?: string): string {
  if (today && iso === today) return tr("النهارده");
  if (today && iso === addDays(today, 1)) return tr("بكرة");
  return new Date(iso + "T12:00:00Z").toLocaleDateString(localeOf(pageLang()), { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}
/** "16:30" as people read it: "4:30 م" */
export function timeText(hhmm: string): string {
  return new Date(`2026-01-01T${hhmm}:00Z`).toLocaleTimeString(localeOf(pageLang()), { timeZone: "UTC", hour: "numeric", minute: "2-digit" });
}
/** "16:30-19:00" as "4:30 م لحد 7:00 م" */
export function windowText(w: string): string {
  return tr("{from} لحد {to}", { from: timeText(w.slice(0, 5)), to: timeText(w.slice(6)) });
}
/** how long it is; an end that is not after the start is the next morning */
export function windowMinutes(w: string): number {
  const at = (x: string) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5));
  const m = at(w.slice(6)) - at(w.slice(0, 5));
  return m > 0 ? m : m + 1440;
}
/** Short human text: "سريعة صباحي ومسائي · 12 ساعة" */
export function availText(d?: Avail | null): string {
  if (isOff(d)) return tr("مش متاح");
  const parts: string[] = [];
  if (d!.quick) {
    const s = SLOTS.filter((x) => d!.quick_slots.includes(x.key)).map((x) => tr(x.label));
    if (s.length === 3 || (!s.length && !d!.custom?.length)) parts.push(tr("سريعة طول اليوم"));
    else if (s.length) parts.push(tr("سريعة {slots}", { slots: s.join(tr(" و")) }));
    for (const w of d!.custom || []) parts.push(windowText(w));
  }
  if (d!.shift_12) parts.push(d!.shift_12_part === "day" ? tr("شيفت 12 ساعة نهاري") : d!.shift_12_part === "night" ? tr("شيفت 12 ساعة ليلي") : tr("شيفت 12 ساعة"));
  if (d!.shift_24) parts.push(tr("شيفت 24 ساعة"));
  return parts.join(" · ");
}
