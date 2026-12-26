import Link from "@/components/LangLink";
import { notFound } from "next/navigation";
import SiteShell, { Crumbs, CtaBand, Faq } from "@/components/customer/SiteShell";
import ChatButton from "@/components/customer/ChatButton";
import PackageCards from "@/components/customer/PackageCards";
import { publicCatalog, publicPackages } from "@/lib/public-data";
import { GENERAL_FAQ, NOT_INCLUDED, SERVICE_PAGES } from "@/lib/services-content";
import { GUIDES } from "@/lib/guides";
import { AREAS } from "@/lib/areas";
import { SITE_URL } from "@/lib/site";
import { CITIES, crumbsLd, faqLd, pageMeta, provider } from "@/lib/seo";
import { getT } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";
type P = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: P) {
  const { slug } = await params;
  const p = SERVICE_PAGES.find((x) => x.slug === slug);
  const { t } = await getT();
  return p ? pageMeta({ title: "{title}: القاهرة والجيزة", vars: { title: t(p.seoTitle) }, description: p.summary, path: `/services/${p.slug}` }) : {};
}

const KIND: Record<string, string> = { quick: "زيارة", shift_12: "شيفت 12 ساعة", shift_24: "شيفت 24 ساعة" };
const List = ({ title, items, no }: { title: string; items: string[]; no?: boolean }) => <div><h2>{title}</h2><ul className={"st-list" + (no ? " no" : "")}>{items.map((x) => <li key={x}>{x}</li>)}</ul></div>;

export default async function ServicePage({ params }: P) {
  const { t, all } = await getT();
  const { slug } = await params;
  const p = all(SERVICE_PAGES.find((x) => x.slug === slug));
  if (!p) notFound();
  const [{ services }, allPackages] = await Promise.all([publicCatalog(), publicPackages()]);
  const list = services.filter((s) => p.match(s.name_ar));
  const pkgs = allPackages.filter((x) => list.some((s) => s.id === x.service_id));
  const others = all(SERVICE_PAGES).filter((x) => x.slug !== p.slug);
  const guides = all(GUIDES).filter((g) => g.services.includes(p.slug));
  const faq = [...p.faq, ...GENERAL_FAQ.slice(0, 2)];
  const path = `/services/${p.slug}`;
  const book = list[0] ? `/book?service=${list[0].id}` : "/book";
  const ask = t("محتاج {title}", { title: p.title });
  const jsonLd = [
    { "@context": "https://schema.org", "@type": "Service", name: p.title, description: p.summary, url: SITE_URL + path, serviceType: "Home nursing", provider, areaServed: CITIES },
    faqLd(faq), crumbsLd([{ name: p.title, path }]),
  ];
  return (
    <SiteShell bookHref={book} bookText={t("اطلب الخدمة")} chatText={ask} jsonLd={jsonLd}>
      <div className="st-top"><div className="lp-wrap">
        <Crumbs items={[{ t: t("الخدمات"), href: "/#services" }, { t: p.title }]} />
        <h1>{p.title}</h1>
        <p className="lp-lead">{p.summary}</p>
        <div className="lp-cta"><Link href={book} className="btn btn-primary lp-big">{t("اطلب الخدمة دي")}</Link><ChatButton className="btn lp-big" text={ask}>{t("احجز بالشات")}</ChatButton></div>
      </div></div>
      <section className="lp-wrap st-sec st-cols"><List title={t("الخدمة بتشمل إيه")} items={p.includes} /><List title={t("مناسبة لمين")} items={p.forWho} /></section>
      <section className="lp-wrap st-sec st-cols"><List title={t("جهّز قبل الزيارة")} items={p.prepare} />{NOT_INCLUDED[p.slug] && <List title={t("مش بتشمل")} items={all(NOT_INCLUDED[p.slug])} no />}</section>
      <section className="lp-wrap st-sec"><div className="st-price">
        <h2>{t("السعر على حسب حالة المريض")}</h2>
        <p>{t("ابعت الطلب من الموقع أو الشات، والسعر النهائي بيوصلك على واتساب بعد ما مختص يراجع الحالة، وقبل أي دفع.")}{" "}<Link href="/guides/home-nursing-cost">{t("إيه اللي بيحدد السعر؟")}</Link></p>
        {list.length > 1 && <div className="st-chips" style={{ marginTop: 0 }}>{list.map((s) => <Link key={s.id} href={`/book?service=${s.id}`}>{t(s.name_ar)}{s.name_ar.includes("ساعة") ? "" : ` · ${t(KIND[s.kind] || "")}`}</Link>)}</div>}
      </div></section>
      {pkgs.length > 0 && <section className="lp-wrap st-sec" id="packages"><h2>{t("محتاجها كذا يوم؟ الباقة أوفر")}</h2><PackageCards list={pkgs} /></section>}
      <section className="lp-wrap st-sec st-split"><div><h2>{t("أسئلة عن الخدمة")}</h2></div><Faq list={faq} /></section>
      {guides.length > 0 && <section className="lp-wrap st-sec"><h2>{t("اقرا قبل ما تطلب")}</h2><div className="st-guides">{guides.slice(0, 3).map((g) => <Link key={g.slug} href={`/guides/${g.slug}`}><h3>{g.title}</h3><p>{g.summary}</p></Link>)}</div></section>}
      <section className="lp-wrap st-sec"><h2>{t("خدمات تانية")}</h2><div className="st-chips">{others.map((o) => <Link key={o.slug} href={`/services/${o.slug}`}>{o.title}</Link>)}</div></section>
      <section className="lp-wrap st-sec"><h2>{t("متاحة في")}</h2><div className="st-chips">{all(AREAS.slice(0, 10)).map((a) => <Link key={a.slug} href={`/areas/${a.slug}`}>{a.name}</Link>)}<Link href="/#areas">{t("كل المناطق")}</Link></div></section>
      <CtaBand title={t("محتاج {title}؟", { title: p.title })} text={t("احكيلنا الحالة والميعاد، ونبعتلك السعر قبل أي دفع.")} bookHref={book} chatText={ask} />
    </SiteShell>
  );
}
