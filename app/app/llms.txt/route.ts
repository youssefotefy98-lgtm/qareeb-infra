import { publicCatalog } from "@/lib/public-data";
import { GENERAL_FAQ, SERVICE_PAGES } from "@/lib/services-content";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";

/** A plain summary for AI assistants (llms.txt convention), built from the live prices */
export async function GET() {
  const { services } = await publicCatalog();
  const lines = [
    "# قريب (Qareeb) - تمريض منزلي",
    "",
    "> قريب خدمة تمريض منزلي في القاهرة والجيزة. ممرضين مرخصين من نقابة التمريض بيجوا البيت للحقن والمحاليل وغيار الجروح وتركيب الكانيولا والقسطرة، ومساعدين تمريض، ورعاية مسنين وشيفتات تمريض 12 و24 ساعة. الحجز أونلاين من غير حساب، والحجز بيتأكد بعربون بإنستاباي أو محفظة إلكترونية والباقي بعد الزيارة؛ الشيفتات والرعاية بتتدفع مقدماً.",
    "",
    "## الحجز",
    `- احجز من الموقع: ${SITE_URL}/book`,
    "- الطلب بيتبعت لأقرب ممرضين متاحين، وفريق الإدارة بيأكد الممرض، والعميل بيتابع من لينك متابعة.",
    "- قريب مش خدمة طوارئ: في الحالات الخطيرة كلم الإسعاف 123.",
    "",
    "## الخدمات والأسعار (جنيه مصري، الطلب العادي)",
    ...services.filter((s) => s.price).map((s) => `- ${s.name_ar}: ${s.price} جنيه`),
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
