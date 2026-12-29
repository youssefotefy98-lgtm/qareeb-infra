import Link from "@/components/LangLink";
import { notFound } from "next/navigation";
import SiteShell, { Crumbs, CtaBand, Faq } from "@/components/customer/SiteShell";
import ChatButton from "@/components/customer/ChatButton";
import Icon, { SERVICE_ICON } from "@/components/customer/Icon";
import { AREAS, areaBySlug } from "@/lib/areas";
import { ADVANTAGES } from "@/lib/marketing";
import { SERVICE_PAGES } from "@/lib/services-content";
import { SITE_URL } from "@/lib/site";
import { crumbsLd, faqLd, pageMeta, provider } from "@/lib/seo";
import { getT } from "@/lib/i18n-server";

export const dynamicParams = false;
export const generateStaticParams = () => AREAS.map((a) => ({ slug: a.slug }));
type P = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: P) {
  const { t } = await getT();
  const a = areaBySlug((await params).slug);
  if (!a) return {};
  return pageMeta({ title: "تمريض منزلي في {name}: ممرض لحد البيت", vars: { name: t(a.name), places: [a.name, ...(a.alt || []).slice(0, 2)].map((x) => t(x)).join(t(" و")) }, path: `/areas/${a.slug}`,
    description: "ممرض مرخّص أو مساعد تمريض يجيلك البيت في {places}: حقن ومحاليل، غيار جروح، قسطرة، رعاية مسنين وشيفتات. احجز من الموقع أو بالشات وتابع الزيارة لحد بابك." });
}

export default async function AreaPage({ params }: P) {
  const { t, all } = await getT();
  const a = all(areaBySlug((await params).slug));
  if (!a) notFound();
  const near = all(a.near.map(areaBySlug)).filter((x): x is NonNullable<typeof x> => !!x);
  const path = `/areas/${a.slug}`;
  const places = [a.name, ...(a.alt || [])];
  const ask = t("عايز ممرض في {name}", { name: a.name });
  const faq = [
    { q: t("بتغطوا {name}؟", { name: a.name }), a: t("أيوه، بنغطي {x}. اكتب العنوان أو ابعت اللوكيشن وإنت بتطلب.", { x: places.join(t(" و")) }) },
    { q: t("الممرض بييجي في قد إيه؟"), a: t("الطلب بيروح لأقرب ممرضين متاحين لعنوانك في {name}. تقدر تطلب في أقرب وقت أو تحدد ميعاد، وأول ما ممرض يتأكد هتعرف اسمه وتتابعه لحد بابك.", { name: a.name }) },
    { q: t("الخدمة بكام؟"), a: t("السعر على حسب حالة المريض. ابعت طلبك من الموقع أو الشات، والسعر النهائي بيتحسب من بيانات المريض ويوصلك على طول، قبل أي دفع.") },
    { q: t("ينفع ممرضة ست؟"), a: t("أيوه، اكتب ده وإنت بتطلب وهنراعيه.") },
  ];
  const jsonLd = [
    { "@context": "https://schema.org", "@type": "Service", name: t("تمريض منزلي في {name}", { name: a.name }), url: SITE_URL + path, serviceType: "Home nursing", provider, areaServed: { "@type": "Place", name: t("{name}، {gov}", { name: a.name, gov: a.gov }) } },
    faqLd(faq), crumbsLd([{ name: t("تمريض منزلي في {name}", { name: a.name }), path }]),
  ];
  return (
    <SiteShell chatText={ask} jsonLd={jsonLd}>
      <div className="st-top"><div className="lp-wrap">
        <Crumbs items={[{ t: a.gov, href: "/#areas" }, { t: a.name }]} />
        <h1>{t("تمريض منزلي في {name}", { name: a.name })}</h1>
        <p className="lp-lead">{t("ممرض مرخّص أو مساعد تمريض يجيلك البيت في {x}. تعرف السعر قبل الدفع، وتتابع الزيارة لحد بابك.", { x: places.join(t(" و")) })}</p>
        <div className="lp-cta"><Link href="/book" className="btn btn-primary lp-big">{t("اطلب ممرض في {name}", { name: a.name })}</Link><ChatButton className="btn lp-big" text={ask}>{t("احجز بالشات")}</ChatButton></div>
      </div></div>
      <section className="lp-wrap st-sec"><h2>{t("الخدمات المتاحة في {name}", { name: a.name })}</h2>
        <div className="st-needs">{all(SERVICE_PAGES).map((p) => <Link key={p.slug} href={`/services/${p.slug}`}><span className="st-ic"><Icon name={SERVICE_ICON[p.slug] ?? "hands"} /></span><b>{p.title}</b></Link>)}</div>
      </section>
      <section className="st-band"><div className="lp-wrap"><h2>{t("إيه اللي بيفرق معاك")}</h2><div className="st-why">{all(ADVANTAGES.slice(0, 3)).map((x) => <div key={x.t}><span className="st-ic"><Icon name={x.icon} /></span><h3>{x.t}</h3><p>{x.d}</p></div>)}</div></div></section>
      <section className="lp-wrap st-sec st-split"><div><h2>{t("أسئلة أهالي {name}", { name: a.name })}</h2></div><Faq list={faq} /></section>
      {near.length > 0 && <section className="lp-wrap st-sec"><h2>{t("مناطق قريبة من {name}", { name: a.name })}</h2><div className="st-chips">{near.map((n) => <Link key={n.slug} href={`/areas/${n.slug}`}>{t("تمريض منزلي في {name}", { name: n.name })}</Link>)}</div></section>}
      <CtaBand title={t("محتاج ممرض في {name}؟", { name: a.name })} text={t("احكيلنا الحالة والميعاد، ونبعتلك السعر قبل أي دفع.")} chatText={ask} />
    </SiteShell>
  );
}
