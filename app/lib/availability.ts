// Shared helpers for nurse availability (nurse calendar + admin team view).
export type Slot = "morning" | "evening" | "night";
export type Avail = { day: string; quick: boolean; quick_slots: Slot[]; shift_12: boolean; shift_24: boolean };

export const SLOTS: { key: Slot; label: string; short: string; hours: string; icon: string }[] = [
  { key: "morning", label: "صباحي", short: "ص", hours: "8ص – 2م", icon: "☀️" },
  { key: "evening", label: "مسائي", short: "م", hours: "2م – 10م", icon: "🌇" },
  { key: "night", label: "ليلي", short: "ل", hours: "10م – 8ص", icon: "🌙" },
];

// Saturday first, the usual week in Egypt
export const WEEKDAYS = ["سبت", "أحد", "اتنين", "تلات", "أربع", "خميس", "جمعة"];

export const emptyDay = (day: string): Avail => ({ day, quick: false, quick_slots: [], shift_12: false, shift_24: false });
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
  return new Date(Date.UTC(year, month - 1, 15)).toLocaleDateString("ar-EG-u-nu-latn", { month: "long", year: "numeric", timeZone: "UTC" });
}
export function dayTitle(iso: string, today?: string): string {
  if (today && iso === today) return "النهارده";
  if (today && iso === addDays(today, 1)) return "بكرة";
  return new Date(iso + "T12:00:00Z").toLocaleDateString("ar-EG-u-nu-latn", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}
/** Short human text: "سريعة صباحي ومسائي · 12 ساعة" */
export function availText(d?: Avail | null): string {
  if (isOff(d)) return "مش متاح";
  const parts: string[] = [];
  if (d!.quick) {
    const s = SLOTS.filter((x) => d!.quick_slots.includes(x.key)).map((x) => x.label);
    parts.push(s.length === 0 || s.length === 3 ? "سريعة طول اليوم" : "سريعة " + s.join(" و"));
  }
  if (d!.shift_12) parts.push("شيفت 12 ساعة");
  if (d!.shift_24) parts.push("شيفت 24 ساعة");
  return parts.join(" · ");
}
