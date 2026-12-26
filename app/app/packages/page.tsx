import Link from "@/components/LangLink";
import SiteShell, { Crumbs } from "@/components/customer/SiteShell";
import ChatButton from "@/components/customer/ChatButton";
import PackageCards from "@/components/customer/PackageCards";
import { PKG_GROUPS, cadence, pct } from "@/lib/packages";
import { publicCardOn, publicPackages } from "@/lib/public-data";
import { BRAND, SITE_URL } from "@/lib/site";
import { crumbsLd, pageMeta, provider } from "@/lib/seo";
import { getT } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export const generateMetadata = () => pageMeta({
  title: "باقات تمريض منزلي ورعاية مسنين أسبوعية وشهرية",
  description: "باقات مساعد تمريض، وشيفتات تمريض 12 و24 ساعة، ورعاية مركزة في البيت، وكورسات حقن وغيار جروح، بخصم لحد 20%. احجز من الموقع أو بالشات.",
  path: "/packages",
});

export default async function PackagesPage({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const { t, all, lang } = await getT();
  const [{ ref }, list, card] = await Promise.all([searchParams, publicPackages(), publicCardOn()]);
  const jsonLd = {
    "@context": "https://schema.org", "@type": "OfferCatalog", name: t("باقات {brand} للتمريض المنزلي"), url: `${SITE_URL}/packages`,
    itemListElement: list.map((p) => ({
      "@type": "Offer", name: t(p.name_ar), url: `${SITE_URL}/book?package=${p.slug}`,
      description: t("{p} بخصم {discount}", { p: cadence(p, lang), discount: pct(p.discount) }),
      itemOffered: { "@type": "Service", name: p.service, provider },
    })),
  };
  return (
    <SiteShell bookHref={ref ? `/book?ref=${encodeURIComponent(ref)}` : "/book"} refCode={ref} chatText={t("عايز باقة")} jsonLd={[jsonLd, crumbsLd([{ name: t("الباقات"), path: "/packages" }])]}>
      <div className="st-top"><div className="lp-wrap">
        <Crumbs items={[{ t: t("الباقات") }]} />
        <h1>{t("باقات الرعاية في البيت")}</h1>
        <p className="lp-lead">{t("لو المريض محتاج رعاية كذا يوم، الباقة بتوفّر لحد {x}، وبتدفع أسبوع بأسبوع. وبنحاول نثبّت نفس الممرض على قد ما نقدر.", { x: pct(Math.max(0, ...list.map((p) => p.discount))) })}</p>
        <div className="st-chips">{all(PKG_GROUPS).filter((g) => list.some((p) => p.grp === g.key)).map((g) => <a key={g.key} href={`#${g.key}`}>{g.title}</a>)}</div>
      </div></div>
      {all(PKG_GROUPS).map((g) => {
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
        <h2>{t("إزاي الباقة بتشتغل؟")}</h2>
        <ol className="st-steps">
          <li><span>1</span><h3>{t("تختار الباقة وأول يوم")}</h3><p>{t("الجلسات أو الشيفتات بتتوزع تلقائياً على الأيام اللي بعده بنفس الميعاد.")}</p></li>
          <li><span>2</span><h3>{t("بنراجع الحالة ونبعتلك السعر")}</h3><p>{t("مختص بيراجع حالة المريض ويبعتلك السعر النهائي على واتساب. بعدها تدفع أول أسبوع {x}، والباقي أسبوع بأسبوع وهنفكرك قبلها.", { x: card ? t("بالفيزا") : t("بالإنستاباي أو المحفظة") })}</p></li>
          <li><span>3</span><h3>{t("تتابع كل جلسة")}</h3><p>{t("من لينك المتابعة: الممرض اتحرك ووصل، وتقرير مكتوب بعد كل جلسة.")}</p></li>
        </ol>
        <div style={{ marginTop: 26 }}><ChatButton text={t("عايز باقة")}>{t("احجز باقتك بالشات")}</ChatButton></div>
        <p className="small muted" style={{ marginTop: 12 }}>{t("الأدوية والمستلزمات بتكون عند المريض.")}</p>
      </section>
    </SiteShell>
  );
}
