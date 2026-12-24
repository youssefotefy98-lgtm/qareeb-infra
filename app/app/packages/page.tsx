import Link from "next/link";
import SiteShell, { Crumbs } from "@/components/customer/SiteShell";
import ChatButton from "@/components/customer/ChatButton";
import PackageCards from "@/components/customer/PackageCards";
import { PKG_GROUPS, cadence, pct } from "@/lib/packages";
import { publicPackages } from "@/lib/public-data";
import { BRAND, SITE_URL } from "@/lib/site";
import { crumbsLd, pageMeta, provider } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = pageMeta({
  title: "باقات تمريض منزلي ورعاية مسنين أسبوعية وشهرية",
  description: "باقات مساعد تمريض، وشيفتات تمريض 12 و24 ساعة، ورعاية مركزة في البيت، وكورسات حقن وغيار جروح، بخصم لحد 20%. السعر على حسب الحالة، اعرفه من الشات.",
  path: "/packages",
});

export default async function PackagesPage({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const [{ ref }, list] = await Promise.all([searchParams, publicPackages()]);
  const jsonLd = {
    "@context": "https://schema.org", "@type": "OfferCatalog", name: `باقات ${BRAND.ar} للتمريض المنزلي`, url: `${SITE_URL}/packages`,
    itemListElement: list.map((p) => ({
      "@type": "Offer", name: p.name_ar, url: `${SITE_URL}/book?package=${p.slug}`,
      description: `${cadence(p)} بخصم ${pct(p.discount)}`,
      itemOffered: { "@type": "Service", name: p.service, provider },
    })),
  };
  return (
    <SiteShell bookHref={ref ? `/book?ref=${encodeURIComponent(ref)}` : "/book"} refCode={ref} chatText="عايز أعرف سعر باقة" jsonLd={[jsonLd, crumbsLd([{ name: "الباقات", path: "/packages" }])]}>
      <div className="st-top"><div className="lp-wrap">
        <Crumbs items={[{ t: "الباقات" }]} />
        <h1>باقات الرعاية في البيت</h1>
        <p className="lp-lead">لو المريض محتاج رعاية كذا يوم، الباقة بتوفّر لحد {pct(Math.max(0, ...list.map((p) => p.discount)))}، وبتدفع أسبوع بأسبوع. وبنحاول نثبّت نفس الممرض على قد ما نقدر.</p>
        <div className="st-chips">{PKG_GROUPS.filter((g) => list.some((p) => p.grp === g.key)).map((g) => <a key={g.key} href={`#${g.key}`}>{g.title}</a>)}</div>
      </div></div>
      {PKG_GROUPS.map((g) => {
        const items = list.filter((p) => p.grp === g.key);
        if (!items.length) return null;
        return (
          <section key={g.key} id={g.key} className="lp-wrap st-sec">
            <h2>{g.title}</h2>
            <p className="muted">{g.sub}</p>
            <PackageCards list={items} refCode={ref} />
          </section>
        );
      })}
      <section className="lp-wrap st-sec">
        <h2>إزاي الباقة بتشتغل؟</h2>
        <ol className="st-steps">
          <li><span>1</span><h3>تختار الباقة وأول يوم</h3><p>الجلسات أو الشيفتات بتتوزع تلقائياً على الأيام اللي بعده بنفس الميعاد.</p></li>
          <li><span>2</span><h3>بنراجع الحالة ونبعتلك السعر</h3><p>مختص بيراجع حالة المريض ويبعتلك السعر النهائي على واتساب. بعدها تدفع أول أسبوع بالإنستاباي أو المحفظة، والباقي أسبوع بأسبوع وهنفكرك قبلها.</p></li>
          <li><span>3</span><h3>تتابع كل جلسة</h3><p>من لينك المتابعة: الممرض اتحرك ووصل، وتقرير مكتوب بعد كل جلسة.</p></li>
        </ol>
        <div style={{ marginTop: 26 }}><ChatButton text="عايز أعرف سعر باقة">اعرف سعر الباقة في الشات</ChatButton></div>
        <p className="small muted" style={{ marginTop: 12 }}>لو حبيت توقف الباقة، الجلسات اللي ماتنفذتش فلوسها بترجعلك حسب <Link href="/terms#refunds">سياسة الإلغاء والاسترداد</Link>. الأدوية والمستلزمات بتكون عند المريض.</p>
      </section>
    </SiteShell>
  );
}
