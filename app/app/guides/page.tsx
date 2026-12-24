import Link from "next/link";
import SiteShell, { Crumbs, CtaBand } from "@/components/customer/SiteShell";
import { GUIDES } from "@/lib/guides";
import { crumbsLd, pageMeta } from "@/lib/seo";

export const metadata = pageMeta({ title: "دليل العيلة لرعاية المريض في البيت", description: "إجابات عملية قبل ما تطلب ممرض: إزاي تختار، وإيه اللي بيحدد السعر، وتجهيز البيت بعد المستشفى، والوقاية من قرح الفراش.", path: "/guides" });

export default function Guides() {
  return (
    <SiteShell jsonLd={[crumbsLd([{ name: "دليل العيلة", path: "/guides" }])]}>
      <div className="st-top"><div className="lp-wrap"><Crumbs items={[{ t: "دليل العيلة" }]} /><h1>دليل العيلة لرعاية المريض في البيت</h1><p className="lp-lead">إجابات مباشرة على اللي بتحتاج تعرفه قبل ما تطلب ممرض، وبعد ما المريض يرجع البيت.</p></div></div>
      <section className="lp-wrap st-sec"><div className="st-guides">{GUIDES.map((g) => <Link key={g.slug} href={`/guides/${g.slug}`}><h2>{g.title}</h2><p>{g.summary}</p></Link>)}</div></section>
      <CtaBand title="محتاج رأي في حالة معينة؟" text="احكي الحالة في الشات، ونقولك الخدمة المناسبة." />
    </SiteShell>
  );
}
