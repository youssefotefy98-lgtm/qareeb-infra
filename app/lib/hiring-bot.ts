import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { BRAND, NURSE_URL, SITE_URL } from "@/lib/site";
import type { BotReply } from "@/lib/bot";

/**
 * Hiring assistant: answers people who want to work with Qareeb (website chat on /join and WhatsApp).
 * No conversation state: each message is matched to a topic; a phone number shows the applicant's status.
 */
const norm = (s: string) => s.trim().replace(/[إأآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
const MENU = ["إزاي أقدّم؟", "المطلوب مني إيه؟", "الفلوس بتتحسب إزاي؟", "الإنترفيو إزاي؟", "الأورينتيشن إيه؟", "الورق المطلوب", "اعرف حالة تقديمي"];
const has = (t: string, words: string[]) => words.some((w) => t.includes(norm(w)));

const STAGE_TEXT: Record<string, string> = {
  applied: "تقديمك وصلنا، بس للأسف مش مناسب دلوقتي",
  screening: "تقديمك اتقبل مبدئياً ✓ فاضل تختار ميعاد الإنترفيو",
  interview: "الإنترفيو بتاعك محدد ✓",
  orientation: "عدّيت الإنترفيو 🎉 الخطوة الجاية: الأورينتيشن",
  documents: "عدّيت الأورينتيشن 🎉 فاضل ترفع ورقك والفيش من التطبيق وتوافق على العقد",
  accepted: "إنت شغال معانا ✓ ادخل على التطبيق",
  rejected: "للأسف ماكملناش في التقديم ده",
};

async function statusFor(phone: string): Promise<string | null> {
  const p = phone.replace(/[^0-9]/g, "").replace(/^20/, "0");
  if (!/^01[0125][0-9]{8}$/.test(p)) return null;
  const db = supabaseAdmin();
  const { data } = await db.from("applicants").select("full_name, stage, token, interview_at, meet_link, screen_note, reject_reason")
    .eq("phone", p).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!data) return null;
  const a = data as { full_name: string; stage: string; token: string; interview_at: string | null; meet_link: string | null; screen_note: string | null; reject_reason: string | null };
  const L = [`أهلاً ${a.full_name.split(" ")[0]} 👋`, STAGE_TEXT[a.stage] || ""];
  if (a.stage === "applied" && a.screen_note) L.push(`السبب: ${a.screen_note}. لو ده اتغير قدّم تاني بعد 90 يوم.`);
  if (a.stage === "rejected" && a.reject_reason) L.push(a.reject_reason);
  if (a.stage === "interview" && a.interview_at) {
    L.push(`الميعاد: ${new Date(a.interview_at).toLocaleString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })}`);
    if (a.meet_link) L.push(`لينك الاجتماع: ${a.meet_link}`);
  }
  if (["screening", "interview"].includes(a.stage)) L.push(`تختار أو تغيّر الميعاد من هنا: ${SITE_URL}/join/${a.token}`);
  if (a.stage === "orientation") L.push(`تختار الميعاد وتشوف تفاصيله من هنا: ${SITE_URL}/join/${a.token}`, "وجهّز الفيش من دلوقتي عشان بياخد كام يوم.");
  if (["documents", "accepted"].includes(a.stage)) L.push(`التطبيق: ${NURSE_URL}/nurse`);
  return L.filter(Boolean).join("\n");
}

export async function hiringTurn(text: string, phone?: string): Promise<BotReply> {
  const t = norm(text || "");
  const apply = `${SITE_URL}/join`;
  if (phone) {
    const st = await statusFor(phone);
    if (st && (has(t, ["حاله", "حالتي", "تقديمي", "الميعاد", "انترفيو", "ميعاد"]) || t.length < 4)) return { messages: [st], options: MENU };
  }
  const phoneInText = t.match(/01[0125][0-9]{8}/)?.[0];
  if (phoneInText) {
    const st = await statusFor(phoneInText);
    return { messages: [st || "مش لاقيين تقديم بالرقم ده. تقدر تقدّم في دقيقتين من هنا: " + apply], options: MENU };
  }
  if (has(t, ["حاله", "حالتي", "تقديمي"])) return { messages: ["اكتب رقم الموبايل اللي قدّمت بيه وهقولك وصلت لفين."] };
  if (has(t, ["ازاي اقدم", "اقدم", "تقديم", "عايز اشتغل", "عايزه اشتغل", "شغل", "وظيف"])) {
    return { messages: [`التقديم من هنا في دقيقتين: ${apply}`, "الخطوات خمسة: التقديم، ثم إنترفيو أونلاين، ثم أورينتيشن، ثم ترفع ورقك والفيش وتوافق على العقد، وبعدها حسابك بيتفعل وتوصلك الطلبات."], options: MENU };
  }
  if (has(t, ["مطلوب", "شروط", "مين ينفع", "مؤهل"])) {
    return { messages: ["• للكل: صورة البطاقة (الوش والضهر) والفيش والتشبيه. لو الفيش لسه بيطلع، الإدارة ممكن تأجله فترة قصيرة.\n• الممرض والأخصائي: كمان ترخيص مزاولة المهنة وكارنيه النقابة.\n• مساعد التمريض والمرافق: مش محتاج نقابة ولا ترخيص، بس خبرة في رعاية المرضى أو كبار السن.\n• تكون ساكن أو تقدر توصل لمناطق في القاهرة أو الجيزة.\n• موبايل عليه إنترنت عشان التطبيق.\n• الشغل بالقطعة (فريلانس): إنت بتحدد الأيام اللي تقدر تشتغلها."], options: MENU };
  }
  if (has(t, ["فلوس", "مرتب", "قبض", "اجر", "بكام", "نسبه", "تحاسب"])) {
    return { messages: ["بتاخد حوالي 75% من سعر الزيارة السريعة و80% من الشيفتات، ومبلغك بيظهرلك قبل ما توافق على أي طلب.", "الحساب كل أسبوعين بتحويل، ونقاطك وتقييمك بيخلوك تاخد طلبات أكتر. والكاش اللي العميل بيديهولك (لو حصل) بيتخصم من مستحقاتك."], options: MENU };
  }
  if (has(t, ["اورينتيشن", "اورنتيشن", "orientation", "تدريب"])) {
    return { messages: ["الأورينتيشن بعد ما تعدّي الإنترفيو: بنعرّفك على شغلنا والتطبيق وقواعد الزيارة والفلوس.", "بتختار ميعاده من اللينك بتاعك، وبيوصلك تأكيد وتذكير على الواتساب."], options: MENU };
  }
  if (has(t, ["انترفيو", "مقابله", "ميعاد", "ميت", "meet"])) {
    return { messages: ["الإنترفيو أونلاين على جوجل ميت، حوالي 20 دقيقة مع مستر محمد سامح.", "بتختار الميعاد اللي يناسبك من اللينك، وبيوصلك لينك الاجتماع على الواتساب، وتذكير قبلها بساعة."], options: MENU };
  }
  if (has(t, ["ورق", "مستند", "فيش", "بطاقه", "كارنيه", "عقد"])) {
    return { messages: ["بعد الأورينتيشن بترفع من التطبيق: البطاقة، والفيش والتشبيه، وصورة شخصية. والممرض والأخصائي كمان كارنيه النقابة وترخيص المزاولة.", "وبتوافق على عقد العمل الحر من التطبيق. ابدأ في الفيش بدري عشان بياخد كام يوم، ولو اتأخر كلم الإدارة."], options: MENU };
  }
  if (has(t, ["منطقه", "مناطق", "فين", "القاهره", "الجيزه"])) {
    return { messages: ["شغالين في القاهرة والجيزة، وبنبعتلك الطلبات القريبة من سكنك."], options: MENU };
  }
  if (has(t, ["حجز", "عايز ممرض", "عميل"])) {
    return { messages: [`ده بوت التوظيف. لو عايز تحجز ممرض لحد البيت: ${SITE_URL}/book`] };
  }
  return { messages: [`أهلاً بيك في ${BRAND.ar} 💚 بندوّر على ممرضين ومساعدين تمريض شاطرين في القاهرة والجيزة.`, "اسألني عن أي حاجة، أو قدّم على طول:"], options: MENU };
}
