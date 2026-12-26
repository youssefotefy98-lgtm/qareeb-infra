/** Shared wording for finding nurses and keeping them (hiring sources, referrals, follow-up calls) */

import { inArabic, tr } from "./i18n.ts";

/** Where applicants come from. The key is what goes in the link: /join?src=<key>, or <key>:<detail> */
export const HIRE_SOURCES: { key: string; label: string; ask?: string }[] = [
  { key: "referral", label: "ترشيح من ممرض عندنا" },
  { key: "friend", label: "زميل أو معارف", ask: "زميل قالي" },
  { key: "facebook", label: "صفحة فيسبوك", ask: "فيسبوك" },
  { key: "fb-group", label: "جروبات فيسبوك", ask: "جروب تمريض" },
  { key: "whatsapp", label: "واتساب", ask: "واتساب" },
  { key: "institute", label: "كلية أو معهد تمريض", ask: "الكلية أو المعهد" },
  { key: "hospital", label: "مستشفى", ask: "المستشفى" },
  { key: "jobs", label: "مواقع وظائف (فرصنا، وظف)", ask: "موقع وظائف" },
  { key: "tiktok", label: "تيك توك", ask: "تيك توك" },
  { key: "google", label: "جوجل", ask: "جوجل" },
];
const LABEL: Record<string, string> = Object.fromEntries(HIRE_SOURCES.map((s) => [s.key, s.label]));
export const sourceGroup = (key: string) => tr(key === "unknown" ? "مش معروف" : LABEL[key] || key);
/** "referral:1007" -> "ترشيح من ممرض عندنا (1007)" */
export function sourceText(source: string) {
  const i = source.indexOf(":");
  return i < 0 ? sourceGroup(source) : `${sourceGroup(source.slice(0, i))} (${source.slice(i + 1)})`;
}

/** Why someone needs a call: what we saw, what to do about it, and an opening message. Order = most serious first. */
export type Reason = { label: string; ask: string; text: (first: string) => string; tone: "danger" | "warning" | "info" };
export const REASONS: Record<string, Reason> = {
  unhappy: { label: "مش مبسوط معانا", tone: "danger", ask: "اسمع منه الأول، واسأله إيه أول حاجة نصلحها.",
    text: (n) => inArabic("أهلاً {n} 👋 معاك {brand}. شكراً على رأيك الصريح. حابب أسمع منك إيه اللي مضايقك عشان نصلحه، إمتى يناسبك نتكلم؟", { n }) },
  low_rating: { label: "جاله تقييم ضعيف", tone: "danger", ask: "اسمع اللي حصل من ناحيته قبل ما تحكم.",
    text: (n) => inArabic("أهلاً {n} 👋 معاك {brand}. حابب أسمع منك آخر زيارة مشيت إزاي من ناحيتك. ينفع أكلمك النهارده؟", { n }) },
  idle: { label: "فاضي ومابنبعتلوش شغل", tone: "warning", ask: "مسجّل أيام ومابيجيلوش شغل. بص على مناطقه ومواعيده، وابعتله أول طلب مناسب.",
    text: (n) => inArabic("أهلاً {n} 👋 معاك {brand}. واخدين بالنا إنك مسجّل أيام وماجالكش شغل قريب. تحب نضيف مناطق أو مواعيد تانية تناسبك؟", { n }) },
  drifting: { label: "بطّل يشتغل معانا", tone: "warning", ask: "ماسجلش أيام ومابيشتغلش من أسبوعين. اسأله لو فيه حاجة خلّته يبعد.",
    text: (n) => inArabic("أهلاً {n} 👋 معاك {brand}. بقالنا فترة ماشوفناكش، كله تمام؟ لو فيه حاجة ضايقتك في الشغل معانا قولي.", { n }) },
  no_first: { label: "اتفعل ولسه مااشتغلش", tone: "warning", ask: "أول زيارة هي اللي بتثبّته. اتأكد إنه مسجّل أيام وشوفله طلب قريب منه.",
    text: (n) => inArabic("أهلاً {n} 👋 معاك {brand}. حسابك شغال وعايزين نبدأ معاك أول زيارة. سجّل أيامك من التطبيق، ولو حاجة واقفة قولي أساعدك.", { n }) },
  pay: { label: "بيرفض عشان المبلغ", tone: "warning", ask: "اسأله على أنهي خدمة بالظبط، واكتب المبلغ اللي قاله في الملاحظة.",
    text: (n) => inArabic("أهلاً {n} 👋 معاك {brand}. شفت إنك اعتذرت عن طلبات عشان المبلغ، حابب أفهم منك أكتر. إمتى يناسبك نتكلم؟", { n }) },
  far: { label: "بيرفض عشان المسافة", tone: "warning", ask: "راجع مناطقه ومكان سكنه في التطبيق.",
    text: (n) => inArabic("أهلاً {n} 👋 معاك {brand}. شفت إن فيه طلبات كانت بعيدة عليك. قولي أنهي مناطق تناسبك عشان نبعتلك الأقرب.", { n }) },
  late: { label: "اتأخر أكتر من مرة", tone: "warning", ask: "اسأل عن السبب الأول: مواصلات، ولا مواعيد لازقة في بعض؟",
    text: (n) => inArabic("أهلاً {n} 👋 معاك {brand}. حصل تأخير في كام زيارة الشهر ده، حابب أعرف لو المواعيد أو المشاوير محتاجة تتظبط.", { n }) },
  first_visit: { label: "خلص أول زيارة", tone: "info", ask: "اسأله مشيت إزاي، وإيه اللي ماكانش واضح.",
    text: (n) => inArabic("أهلاً {n} 👋 معاك {brand}. مبروك أول زيارة معانا 💚 مشيت إزاي؟ فيه حاجة ماكانتش واضحة أو محتاج مساعدة فيها؟", { n }) },
  month1: { label: "عدّى عليه شهر", tone: "info", ask: "اسأله: إيه أحسن حاجة، وإيه أكتر حاجة بتضايقك؟",
    text: (n) => inArabic("أهلاً {n} 👋 معاك {brand}. بقالك شهر معانا 💚 حابب أعرف إيه أحسن حاجة في الشغل، وإيه أكتر حاجة محتاجة تتحسن؟", { n }) },
  month3: { label: "عدّى عليه 3 شهور", tone: "info", ask: "اسأله عايز يوصل لإيه معانا، ومين من زمايله ينفع معانا.",
    text: (n) => inArabic("أهلاً {n} 👋 معاك {brand}. 3 شهور معانا، شكراً ليك 💚 حابب نتكلم عن شغلك معانا الفترة الجاية وتحب تكبر في إيه.", { n }) },
};
