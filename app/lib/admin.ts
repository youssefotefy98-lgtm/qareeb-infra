/** Shared wording and helpers for the management screens */
import { dateTime, money, timeOnly, waLink } from "@/lib/format";
import { inArabic, localeOf, pageLang, tr } from "@/lib/i18n";

export type QueueItem = {
  kind: string; level: 1 | 2 | 3; request_id: string | null; code: number | null; title: string | null;
  detail: string | null; phone: string | null; since: string | null; ref: string | null;
};
export type TodayVisit = { id: string; request_id: string; code: number; patient: string | null; service: string | null; nurse: string | null; status: string; starts_at: string };
export type Queue = { items: QueueItem[]; stages: Partial<Record<StageKey, number>>; today: TodayVisit[] };

/** The path of an open request. A request sits in exactly one stage. */
export type StageKey = "price" | "nurse" | "deposit" | "confirm" | "upcoming" | "active";
export const STAGES: { key: StageKey; label: string; hint: string }[] = [
  { key: "price", label: "تحديد السعر", hint: "مستنية بيانات المريض أو سعر منك" },
  { key: "nurse", label: "اختيار ممرض", hint: "مستنيين ممرض يوافق" },
  { key: "deposit", label: "الدفع", hint: "مستنيين العميل يدفع" },
  { key: "confirm", label: "تأكيد الحركة", hint: "كله جاهز، أكّد على الممرض" },
  { key: "upcoming", label: "مؤكد", hint: "الممرض عارف العنوان والميعاد" },
  { key: "active", label: "شغال دلوقتي", hint: "في الطريق أو عند المريض" },
];

const chatText = (i: QueueItem) => [i.phone || tr("ماسابش رقمه"), i.detail && `"${i.detail}"`].filter(Boolean).join(" · ");

/** What each to-do means, and the word on its button */
export const QUEUE_KIND: Record<string, { label: string; action: string; detail?: (i: QueueItem) => string }> = {
  patient_urgent: { label: "حالة المريض عاجلة", action: "اقرا التقرير" },
  reading_alert: { label: "قراءة برّه الحدود", action: "اقرا التقرير" },
  emergency: { label: "طوارئ من الممرض", action: "افتح الطلب" },
  problem: { label: "الممرض بلّغ عن مشكلة", action: "افتح الطلب" },
  nurse_late: { label: "الممرض هيتأخر", action: "افتح الطلب" },
  not_moving: { label: "الممرض لسه ماتحركش", action: "تابع" },
  not_confirmed: { label: "الممرض ماأكدش إنه جاي", action: "كلمه وأكّد" },
  not_closed: { label: "الزيارة خلص وقتها ولسه مفتوحة", action: "تابع واقفلها" },
  shift_early: { label: "شيفت خلص قبل وقته", action: "افتح الطلب" },
  no_nurse_session: { label: "زيارة من غير ممرض", action: "حط ممرض" },
  claim: { label: "ممرض عايز ياخد الزيارة", action: "وافق أو ارفض" },
  payment: { label: "تحويل مستني تأكيدك", action: "راجع التحويل", detail: (i) => money(i.detail) },
  confirm: { label: "أكّد على الممرض يتحرك", action: "أكّد" },
  price: { label: "محتاج سعر نهائي", action: "حدد السعر" },
  pick_nurse: { label: "محتاج ممرض", action: "اختار ممرض" },
  no_reply: { label: "الممرضين ماردوش", action: "تابع", detail: (i) => (Number(i.detail) === 1 ? tr("اتبعت لممرض واحد") : tr("اتبعت لـ {n} ممرضين", { n: i.detail })) },
  deposit: { label: "العميل لسه مادفعش دفعة التأكيد", action: "فكّره", detail: (i) => money(i.detail) },
  refund: { label: "فلوس لازم ترجع للعميل", action: "سجّل الاسترداد", detail: (i) => money(i.detail) },
  balance: { label: "باقي فلوس بعد الزيارة", action: "حصّل", detail: (i) => money(i.detail) },
  bot_emergency: { label: "طوارئ من الشات", action: "كلّمه واتساب", detail: chatText },
  bot_complaint: { label: "شكوى من الشات", action: "كلّمه واتساب", detail: chatText },
  bot_human: { label: "عايز يكلم حد من الفريق", action: "كلّمه واتساب", detail: chatText },
  supply_problem: { label: "مشكلة في المستلزمات", action: "افتحها" },
  supply_pharmacy: { label: "مستلزمات محتاجة صيدلية", action: "اختار صيدلية" },
  supply_silent: { label: "الصيدلية ماردتش", action: "تابع" },
  supply_late: { label: "المستلزمات اتأخرت", action: "تابع" },
  complaint: { label: "شكوى مفتوحة", action: "افتح الطلب" },
  license: { label: "ترخيص ممرض منتهي أو قرب ينتهي", action: "افتح ورقه", detail: (i) => tr("بينتهي {date}", { date: i.detail }) },
  experience: { label: "شهادة خبرة مستنية مراجعة", action: "راجع الشهادة" },
  papers: { label: "ورق ممرض محتاج يتجهز للعميل", action: "جهّز الورق" },
  docs: { label: "ورق ممرض مستني مراجعة", action: "راجع الورق" },
  interview: { label: "إنترفيو النهارده", action: "التفاصيل" },
  interview_result: { label: "سجّل نتيجة الإنترفيو", action: "سجّلها" },
};

export const fromChat = (i: QueueItem) => i.kind.startsWith("bot_");

export function queueHref(i: QueueItem) {
  if (fromChat(i)) return waLink(i.phone, inArabic("أهلاً بيك 👋 معاك فريق {brand}، وصلنا إنك محتاج تكلمنا. نقدر نساعدك في إيه؟")) || "";
  if (i.request_id) return `/admin/requests?r=${i.request_id}`;
  if (i.kind.startsWith("supply_")) return "/admin/supplies";
  if (i.kind === "docs" || i.kind === "license" || i.kind === "experience" || i.kind === "papers") return `/admin/nurses?docs=${i.ref}`;
  if (i.kind.startsWith("interview")) return "/admin/hiring";
  return "/admin/customers?f=complaints";
}

export const VISIT_LABEL: Record<string, string> = {
  scheduled: "مستنية", confirmed: "مستنية", on_the_way: "في الطريق", arrived: "وصل", started: "شغال", handed_over: "اتسلّمت",
  completed: "خلصت", cancelled: "اتلغت", no_show: "ماحضرش",
};

export const EVENT_LABEL: Record<string, string> = {
  choice_declined: "اللي العميل اختاره مش متاح، والعميل اتبلّغ",
  offer_sent: "الطلب اتبعت لممرض", offer_reminder: "الممرض اتفكّر على واتساب", offer_expired: "الممرض ماردش في الوقت",
  nurse_accepted: "الممرض قال متاح", nurse_declined: "الممرض اعتذر", admin_confirmed: "الإدارة أكدت على الممرض يتحرك",
  visit_reminder: "الممرض اتفكّر بالزيارة", not_moving: "تنبيه: الممرض لسه ماتحركش", on_the_way: "الممرض اتحرك", arrived: "الممرض وصل",
  started: "الزيارة بدأت", report: "تقرير الزيارة اتكتب", handover: "الشيفت اتسلّم", completed: "الزيارة خلصت", cancelled: "اتلغى",
  emergency: "الممرض ضغط طوارئ", nurse_late: "الممرض بلّغ إنه هيتأخر", nurse_problem: "الممرض بلّغ عن مشكلة",
  payment_submitted: "العميل بعت تحويل", payment_confirmed: "التحويل اتأكد", payment_rejected: "التحويل اترفض", balance_due: "العميل اتطلب منه الباقي",
  cash_collected: "الممرض استلم كاش", refund_due: "مستحق استرداد للعميل", refund_sent: "الفلوس رجعت للعميل", package_topup: "العميل اتفكّر بدفعة الأسبوع الجاي",
  nurse_changed: "الممرض اتغيّر", session_removed: "الجلسة اتشالت من الممرض", shift_open: "الزيارة اتعرضت على الممرضين", shift_claimed: "ممرض طلب ياخد الزيارة",
  shift_early: "الشيفت خلص قبل وقته", shift_time_up: "وقت الشيفت خلص، والممرض اتفكّر يقفله", times_edited: "الإدارة عدّلت وقت البداية والنهاية",
  confirm_ask: "الممرض اتسأل: جاي ولا لأ؟", confirm_reminder: "الممرض اتفكّر يأكد", shift_confirmed: "الممرض أكد إنه جاي", not_confirmed: "تنبيه: الممرض ماأكدش إنه جاي",
  penalty: "رجوع في شيفت من غير عذر", penalty_lifted: "عذر الممرض اتقبل",
  price_set: "السعر النهائي اتبعت للعميل",
  case_changed: "العميل غيّر بيانات المريض، والسعر ماتغيرش",
  patient_urgent: "الممرض كتب إن حالة المريض عاجلة", patient_urgent_closed: "الإدارة تابعت الحالة العاجلة",
  reading_alert: "قراءة برّه الحدود", reading_alert_closed: "الإدارة تابعت القراءة", nurse_out: "الممرض اعتذر، والأسرة اتبلغت",
};

/** "من 14 دقيقة", "بعد ساعتين", "من 3 أيام"; "14 minutes ago", "in 2 hours" */
export function ago(v: string | null | undefined) {
  if (!v) return "";
  const mins = Math.round((Date.now() - new Date(v).getTime()) / 60000);
  const m = Math.abs(mins);
  if (m < 1) return tr("دلوقتي");
  const days = Math.floor(m / 1440);
  if (pageLang() === "en") {
    const [n, unit] = m < 60 ? [m, "minute"] : m < 1440 ? [Math.round(m / 60), "hour"] : [days, "day"];
    const text = `${n} ${unit}${n === 1 ? "" : "s"}`;
    return mins >= 0 ? `${text} ago` : `in ${text}`;
  }
  const text = m < 60 ? minutes(m) : m < 1440 ? hours(Math.round(m / 60)) : days === 1 ? "يوم" : days === 2 ? "يومين" : days <= 10 ? `${days} أيام` : `${days} يوم`;   // Arabic only
  return (mins >= 0 ? "من " : "بعد ") + text;
}
const minutes = (m: number) => (m === 1 ? "دقيقة" : m === 2 ? "دقيقتين" : m <= 10 ? `${m} دقايق` : `${m} دقيقة`);   // Arabic only
const hours = (h: number) => (h === 1 ? "ساعة" : h === 2 ? "ساعتين" : h <= 10 ? `${h} ساعات` : `${h} ساعة`);   // Arabic only

const cairoDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
/** "النهارده 5:00 م", "بكرة 9:00 ص", otherwise the date */
export function whenText(v: string | null | undefined) {
  if (!v) return "—";
  const day = cairoDay(new Date(v));
  if (day === cairoDay(new Date())) return `${tr("النهارده")} ${timeOnly(v)}`;
  if (day === cairoDay(new Date(Date.now() + 86400000))) return `${tr("بكرة")} ${timeOnly(v)}`;
  if (day === cairoDay(new Date(Date.now() - 86400000))) return `${tr("امبارح")} ${timeOnly(v)}`;
  return dateTime(v);
}
/** For small cards: "السبت 3:51 م" inside the coming week, "26 ديسمبر" further away */
export function whenShort(v: string) {
  const near = Math.abs(new Date(v).getTime() - Date.now()) < 6 * 86400000;
  const w = whenText(v);
  if (["النهارده", "بكرة", "امبارح"].some((d) => w.startsWith(tr(d)))) return w;
  const opt = near ? { weekday: "long" as const } : { day: "numeric" as const, month: "long" as const };
  return `${new Date(v).toLocaleDateString(localeOf(pageLang()), { timeZone: "Africa/Cairo", ...opt })} ${timeOnly(v)}`;
}
export const todayCairo = (offsetDays = 0) => cairoDay(new Date(Date.now() + offsetDays * 86400000));
