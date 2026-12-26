import Link from "@/components/LangLink";
import SiteShell, { Crumbs, CtaBand } from "@/components/customer/SiteShell";
import { GUIDES } from "@/lib/guides";
import { crumbsLd, pageMeta } from "@/lib/seo";
import { getT } from "@/lib/i18n-server";

export const generateMetadata = () => pageMeta({ title: "دليل العيلة لرعاية المريض في البيت", description: "إجابات عملية قبل ما تطلب ممرض: إزاي تختار، وإيه اللي بيحدد السعر، وتجهيز البيت بعد المستشفى، والوقاية من قرح الفراش.", path: "/guides" });

export default async function Guides() {
  const { t, all } = await getT();
  return (
    <SiteShell jsonLd={[crumbsLd([{ name: t("دليل العيلة"), path: "/guides" }])]}>
      <div className="st-top"><div className="lp-wrap"><Crumbs items={[{ t: t("دليل العيلة") }]} /><h1>{t("دليل العيلة لرعاية المريض في البيت")}</h1><p className="lp-lead">{t("إجابات مباشرة على اللي بتحتاج تعرفه قبل ما تطلب ممرض، وبعد ما المريض يرجع البيت.")}</p></div></div>
      <section className="lp-wrap st-sec"><div className="st-guides">{all(GUIDES).map((g) => <Link key={g.slug} href={`/guides/${g.slug}`}><h2>{g.title}</h2><p>{g.summary}</p></Link>)}</div></section>
      <CtaBand title={t("محتاج رأي في حالة معينة؟")} text={t("احكي الحالة في الشات، ونقولك الخدمة المناسبة.")} />
    </SiteShell>
  );
}
