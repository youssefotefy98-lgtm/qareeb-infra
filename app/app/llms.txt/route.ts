import { publicCatalog, publicPackages } from "@/lib/public-data";
import { GENERAL_FAQ, SERVICE_PAGES } from "@/lib/services-content";
import { BRAND, SITE_URL } from "@/lib/site";
import { GUIDES } from "@/lib/guides";
import { AREAS } from "@/lib/areas";
import { cadence } from "@/lib/packages";
import { inArabic, translateAll } from "@/lib/i18n";

export const dynamic = "force-dynamic";

/** A plain summary for AI assistants (llms.txt convention). No prices: they depend on the case. */
export async function GET() {
  const [{ services }, packages] = await Promise.all([publicCatalog(), publicPackages()]);
  const lines = [
    `# ${BRAND.ar} (${BRAND.en}) - تمريض منزلي`,
    "",
    `> ${BRAND.ar} خدمة تمريض منزلي في القاهرة والجيزة. ممرضين معاهم ترخيص مزاولة المهنة وكارنيه النقابة بيجوا البيت للحقن والمحاليل وغيار الجروح وتركيب الكانيولا والقسطرة، ومساعدين تمريض، ورعاية مسنين وشيفتات تمريض 12 و24 ساعة، ورعاية مركزة ICU في البيت، وباقات أسبوعية وشهرية بخصم. الحجز أونلاين أو من الشات من غير حساب. السعر بيتحدد على حسب حالة المريض: السعر النهائي بيتحسب من بيانات المريض ويوصل للعميل على طول، قبل أي دفع.`,
    "",
    "## الحجز",
    `- احجز من الموقع: ${SITE_URL}/book`,
    "- الطلب بيتبعت لأقرب ممرضين متاحين، وفريق الإدارة بيأكد الممرض، والعميل بيتابع من لينك متابعة.",
    `- ${BRAND.ar} مش خدمة طوارئ: في الحالات الخطيرة كلم الإسعاف 123.`,
    "",
    "## الخدمات",
    ...services.map((s) => `- ${s.name_ar}`),
    "- السعر على حسب حالة المريض. الحجز من الموقع أو من الشات أو واتساب.",
    "",
    "## الباقات",
    `- كل الباقات: ${SITE_URL}/packages`,
    ...packages.map((p) => `- ${p.name_ar}: ${cadence(p)} بخصم ${Math.round(p.discount * 100)}% عن الجلسات المنفصلة`),
    "- الباقة بتتدفع أسبوع بأسبوع.",
    "",
    "## خارج من المستشفى",
    `- [رعاية بعد الخروج من المستشفى](${SITE_URL}/after-hospital): ممرض أو مساعد تمريض أو رعاية مركزة في البيت بخطة الطبيب، من أول يوم.`,
    "",
    "## مسافر وأهلك في مصر",
    `- [رعاية لأهلك وإنت مسافر](${SITE_URL}/abroad): احجز برقمك الدولي وتابع الزيارة وتقريرها من مكانك.`,
    "",
    "## دليل العيلة",
    `- [مين بييجي بيتك وإزاي بنختار الممرضين](${SITE_URL}/standards)`,
    ...translateAll(GUIDES, inArabic).map((g) => `- [${g.title}](${SITE_URL}/guides/${g.slug}): ${g.answer}`),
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
    `- [شروط الخدمة](${SITE_URL}/terms)`,
    `- [سياسة الخصوصية](${SITE_URL}/privacy)`,
  ];
  return new Response(lines.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
