import { durationText } from "@/lib/format";
import { localeOf, pageLang, tr, type Lang } from "@/lib/i18n";

const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });

/** "النهارده" / "بكرة" / "الأحد 28 ديسمبر", in Cairo time */
export function dayText(v: string, lang: Lang = pageLang()) {
  const d = new Date(v), now = new Date();
  if (day(d) === day(now)) return lang === "en" ? "Today" : "النهارده";
  if (day(d) === day(new Date(now.getTime() + 86400000))) return lang === "en" ? "Tomorrow" : "بكرة";
  return d.toLocaleDateString(localeOf(lang), { timeZone: "Africa/Cairo", weekday: "long", day: "numeric", month: "long" });
}

/** "4:40 م", without seconds or a leading zero */
export function clock(v: string, lang: Lang = pageLang()) {
  return new Date(v).toLocaleTimeString(localeOf(lang), { timeZone: "Africa/Cairo", hour: "numeric", minute: "2-digit", hour12: true });
}

/** "9:09 م", or "بكرة 9:09 ص" when it is not today: a 24-hour shift ends at the hour it began */
export function endText(v: string) {
  return day(new Date(v)) === day(new Date()) ? clock(v) : `${dayText(v)} ${clock(v)}`;
}

/** "بعد 3 ساعات", or null when it is past or more than a day away */
export function inText(v: string) {
  const m = Math.round((new Date(v).getTime() - Date.now()) / 60000);
  return m > 0 && m < 24 * 60 ? tr("بعد {time}", { time: durationText(m) }) : null;
}

const minutesBetween = (a: string, b: string | number) => (new Date(b).getTime() - new Date(a).getTime()) / 60000;

/** "من 9:05 ص لحد 9:10 م (12 ساعة و5 دقايق)", or null when the start was never recorded */
export function workedText(start?: string | null, end?: string | null) {
  if (!start) return null;
  return end ? tr("من {start} لحد {end} ({time})", { start: clock(start), end: clock(end), time: durationText(minutesBetween(start, end)) }) : tr("بدأت {start}", { start: clock(start) });
}

/** Where a running shift stands: how much is done, how much is left, and whether closing now is early */
export function shiftNow(start: string, due: string, earlyMinutes: number, now = Date.now()) {
  const total = minutesBetween(start, due), done = Math.max(0, minutesBetween(start, now)), left = total - done;
  return { percent: Math.min(100, Math.round((done / total) * 100)), done: durationText(done), left: durationText(Math.abs(left)), over: left <= 0, early: left > earlyMinutes };
}

export const END_REASON: Record<string, string> = {
  family: "الأهل طلبوا كده", hospital: "المريض اتنقل المستشفى", replaced: "ممرض تاني استلم مني", nurse: "ظرف عندي", other: "سبب تاني",
};

export function personText(age: number | null, gender: string | null) {
  const who = gender === "female" ? tr("مريضة") : gender === "male" ? tr("مريض") : tr("المريض");
  return age ? tr("{who}، {age} سنة", { who, age }) : who;
}

/** An instant as a date-and-time field shows it, always in Cairo time wherever the browser is */
export function cairoInput(v: string) {
  return new Date(v).toLocaleString("sv-SE", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(" ", "T");
}
/** The way back. Cairo is two or three hours ahead of UTC, depending on the season */
export function fromCairoInput(v: string) {
  return ["+03:00", "+02:00"].map((o) => new Date(v + ":00" + o).toISOString()).find((x) => cairoInput(x) === v) ?? new Date(v + ":00+02:00").toISOString();
}
