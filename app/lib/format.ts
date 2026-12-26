import { localeOf, pageLang, tr, trMessage, type Lang } from "./i18n.ts";

// Every date and number text takes the language; in the browser it is the page's own when left out
export type RequestStatus =
  | "new" | "offered" | "nurse_accepted" | "confirmed" | "in_progress" | "completed" | "cancelled";

export const STATUS_LABEL: Record<RequestStatus, string> = {
  new: "جديد",
  offered: "مستني رد الممرض",
  nurse_accepted: "مستني تأكيدك",
  confirmed: "مؤكد",
  in_progress: "جاري",
  completed: "خلص",
  cancelled: "ملغي",
};

export const STATUS_CHIP: Record<RequestStatus, string> = {
  new: "chip-info",
  offered: "chip-warning",
  nurse_accepted: "chip-brand",
  confirmed: "chip-success",
  in_progress: "chip-success",
  completed: "",
  cancelled: "chip-danger",
};

export const SOURCE_LABEL: Record<string, string> = {
  website: "الموقع",
  whatsapp: "واتساب",
  partner: "شريك",
  phone: "تليفون",
  admin: "الإدارة",
};

export const CATEGORY_LABEL: Record<string, string> = {
  specialist: "أخصائي",
  technician: "فني",
  aide: "مساعد",
};

export const OFFER_LABEL: Record<string, string> = {
  sent: "اتبعت، مستني رده",
  accepted: "قال متاح",
  declined: "اعتذر",
  expired: "ماردش في الوقت",
  withdrawn: "اتسحب",
  confirmed: "اتأكد",
};

export function money(v: number | string | null | undefined, lang: Lang = pageLang()) {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  const amount = n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return lang === "en" ? `EGP ${amount}` : `${amount} ج`;   // Arabic only
}

const cairo = { timeZone: "Africa/Cairo" } as const;

export function dateTime(v: string | null | undefined, lang: Lang = pageLang()) {
  if (!v) return "—";
  return new Date(v).toLocaleString(localeOf(lang), { ...cairo, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
}

export function timeOnly(v: string | null | undefined, lang: Lang = pageLang()) {
  if (!v) return "—";
  return new Date(v).toLocaleTimeString(localeOf(lang), { ...cairo, hour: "numeric", minute: "2-digit", hour12: true });
}

/** "45 دقيقة" or "3 ساعات و10 دقايق"; "45 minutes" or "3 hours 10 min" */
export function durationText(mins: number, lang: Lang = pageLang()) {
  const m = Math.max(0, Math.round(mins));
  if (lang === "en") {
    const eh = Math.floor(m / 60), em = m % 60, hours = `${eh} hour${eh === 1 ? "" : "s"}`;
    return m < 60 ? `${m} minute${m === 1 ? "" : "s"}` : em ? `${hours} ${em} min` : hours;
  }
  const ms = (n: number) => (n === 1 ? "دقيقة" : n === 2 ? "دقيقتين" : n >= 3 && n <= 10 ? `${n} دقايق` : `${n} دقيقة`);   // Arabic only
  if (m < 60) return ms(m);
  const h = Math.floor(m / 60), r = m % 60;
  const hs = h === 1 ? "ساعة" : h === 2 ? "ساعتين" : h <= 10 ? `${h} ساعات` : `${h} ساعة`;   // Arabic only
  return r ? `${hs} و${ms(r)}` : hs;   // Arabic only
}

/** wa.me link from an Egyptian number in any common form, or a foreign one that starts with + */
export function waLink(phone: string | null | undefined, text?: string) {
  if (!phone) return null;
  let d = phone.replace(/[^0-9]/g, "");
  if (!phone.trim().startsWith("+")) {
    if (d.startsWith("0")) d = "2" + d;
    if (!d.startsWith("20")) d = "20" + d;
  }
  return `https://wa.me/${d}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

export function minutesLeft(v: string | null | undefined) {
  if (!v) return null;
  return Math.round((new Date(v).getTime() - Date.now()) / 60000);
}

/** Offset of Cairo from UTC, in minutes, at a given instant (handles summer time). */
function cairoOffset(at: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Cairo", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** "2026-12-21T13:00" typed as Cairo time -> ISO instant */
export function cairoLocalToIso(local: string) {
  const naive = new Date(local + ":00Z");
  const offset = cairoOffset(naive);
  return new Date(naive.getTime() - offset * 60000).toISOString();
}

export function errorText(e: unknown) {
  if (!e) return "";
  if (typeof e === "string") return trMessage(e);
  const m = (e as { message?: string }).message || "";
  if (/failed to fetch|network|load failed/i.test(m)) return tr("مفيش اتصال بالسيرفر، اتأكد من النت وجرّب تاني");
  if (/permission denied|row-level security/i.test(m)) return tr("مش مسموحلك تعمل الخطوة دي");
  // technical database messages never reach the screen in English
  if (/duplicate key/i.test(m)) return /phone/i.test(m) ? tr("رقم الموبايل ده متسجل على حساب تاني") : /email/i.test(m) ? tr("الإيميل ده متسجل قبل كده") : tr("البيانات دي متسجلة قبل كده");
  if (/violates foreign key/i.test(m)) return tr("مش ممكن، فيه بيانات تانية مربوطة بيه");
  if (/violates check constraint|invalid input/i.test(m)) return tr("فيه قيمة مش مقبولة، راجع البيانات");
  if (/out of range for type|numeric field overflow/i.test(m)) return tr("فيه رقم كبير زيادة عن الطبيعي، راجع الأرقام");
  if (/null value in column/i.test(m)) return tr("فيه خانة مطلوبة فاضية");
  if (/only management/i.test(m)) return tr("الخطوة دي للإدارة بس");
  if (/nurses only/i.test(m)) return tr("الخطوة دي من حساب الممرض بس");
  if (/nurse has not accepted/i.test(m)) return tr("الممرض لسه ماوافقش على الطلب ده");
  if (/visit not found|offer not found/i.test(m)) return tr("مش لاقيين الزيارة دي، اعمل تحديث للصفحة");
  if (/not your (visit|request)|only the assigned nurse/i.test(m)) return tr("الزيارة دي مش متسجلة باسمك");
  if (/no price rule/i.test(m)) return tr("الخدمة دي مالهاش سعر في المنطقة دي، ظبط الأسعار الأول");
  if (/JWT|token is expired|not authenticated/i.test(m)) return tr("الجلسة انتهت، ادخل تاني");
  if (/[\u0600-\u06FF]/.test(m)) return trMessage(m);                    // our own Arabic messages pass through
  return m ? tr("حصل خطأ، جرّب تاني. لو اتكرر ابعت صورة الشاشة للإدارة.") : tr("حصل خطأ، جرّب تاني");
}
