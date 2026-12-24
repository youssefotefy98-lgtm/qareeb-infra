import { durationText } from "@/lib/format";

const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });

/** "النهارده" / "بكرة" / "الأحد 28 ديسمبر", in Cairo time */
export function dayText(v: string) {
  const d = new Date(v), now = new Date();
  if (day(d) === day(now)) return "النهارده";
  if (day(d) === day(new Date(now.getTime() + 86400000))) return "بكرة";
  return d.toLocaleDateString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", weekday: "long", day: "numeric", month: "long" });
}

/** "4:40 م", without seconds or a leading zero */
export function clock(v: string) {
  return new Date(v).toLocaleTimeString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", hour: "numeric", minute: "2-digit" });
}

/** "بعد 3 ساعات", or null when it is past or more than a day away */
export function inText(v: string) {
  const m = Math.round((new Date(v).getTime() - Date.now()) / 60000);
  return m > 0 && m < 24 * 60 ? `بعد ${durationText(m)}` : null;
}

export function personText(age: number | null, gender: string | null) {
  const who = gender === "female" ? "مريضة" : gender === "male" ? "مريض" : "المريض";
  return age ? `${who}، ${age} سنة` : who;
}
