import { publicCatalog, publicPackages } from "@/lib/public-data";
import { GENERAL_FAQ, SERVICE_PAGES } from "@/lib/services-content";
import { SITE_URL } from "@/lib/site";
import { AREAS } from "@/lib/areas";
import { cadence } from "@/lib/packages";

export const dynamic = "force-dynamic";

/** A plain summary for AI assistants (llms.txt convention). No prices: they depend on the case. */
export async function GET() {
  const [{ services }, packages] = await Promise.all([publicCatalog(), publicPackages()]);
  const lines = [
    "# قريب (Qareeb) - تمريض منزلي",
    "",
    "> قريب خدمة تمريض منزلي في القاهرة والجيزة. ممرضين مرخصين من نقابة التمريض بيجوا البيت للحقن والمحاليل وغيار الجروح وتركيب الكانيولا والقسطرة، ومساعدين تمريض، ورعاية مسنين وشيفتات تمريض 12 و24 ساعة، ورعاية مركزة ICU في البيت، وباقات أسبوعية وشهرية بخصم. الحجز أونلاين أو من الشات من غير حساب. السعر بيتحدد على حسب حالة المريض: الشات بيدي سعر مبدئي، ومختص بيراجع الحالة ويبعت السعر النهائي على واتساب قبل أي دفع.",
    "",
    "## الحجز",
    `- احجز من الموقع: ${SITE_URL}/book`,
    "- الطلب بيتبعت لأقرب ممرضين متاحين، وفريق الإدارة بيأكد الممرض، والعميل بيتابع من لينك متابعة.",
    "- قريب مش خدمة طوارئ: في الحالات الخطيرة كلم الإسعاف 123.",
    "",
    "## الخدمات",
    ...services.map((s) => `- ${s.name_ar}`),
    "- السعر على حسب حالة المريض؛ اعرفه من الشات على الموقع أو واتساب.",
    "",
    "## الباقات",
    `- كل الباقات: ${SITE_URL}/packages`,
    ...packages.map((p) => `- ${p.name_ar}: ${cadence(p)} بخصم ${Math.round(p.discount * 100)}% عن الجلسات المنفصلة`),
    "- الباقة بتتدفع أسبوع بأسبوع.",
    "",
    "## خارج من المستشفى",
    `- [رعاية بعد الخروج من المستشفى](${SITE_URL}/after-hospital): ممرض أو مساعد تمريض أو رعاية مركزة في البيت بخطة الطبيب، من أول يوم.`,
    "",
    "## المناطق",
    ...AREAS.map((a) => `- [تمريض منزلي في ${a.name}](${SITE_URL}/areas/${a.slug})`),
    "",
    "## صفحات الخدمات",
    ...SERVICE_PAGES.map((p) => `- [${p.title}](${SITE_URL}/services/${p.slug}): ${p.summary}`),
    "",
    "## أسئلة شائعة",
    ...GENERAL_FAQ.map((f) => `- ${f.q} ${f.a}`),
    "",
    "## سياسات",
    `- [شروط الخدمة وسياسة الإلغاء والاسترداد](${SITE_URL}/terms#refunds)`,
    "- الإلغاء قبل ما الممرض يتحرك: المدفوع كله بيرجع. الاسترداد خلال 7 أيام بنفس طريقة الدفع.",
    `- [سياسة الخصوصية](${SITE_URL}/privacy)`,
  ];
  return new Response(lines.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
