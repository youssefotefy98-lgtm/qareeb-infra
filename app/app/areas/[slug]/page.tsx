import Link from "next/link";
import { notFound } from "next/navigation";
import SiteShell, { Crumbs, CtaBand, Faq } from "@/components/customer/SiteShell";
import ChatButton from "@/components/customer/ChatButton";
import Icon, { SERVICE_ICON } from "@/components/customer/Icon";
import { AREAS, areaBySlug } from "@/lib/areas";
import { ADVANTAGES } from "@/lib/marketing";
import { SERVICE_PAGES } from "@/lib/services-content";
import { SITE_URL } from "@/lib/site";
import { crumbsLd, faqLd, pageMeta, provider } from "@/lib/seo";

export const dynamicParams = false;
export const generateStaticParams = () => AREAS.map((a) => ({ slug: a.slug }));
type P = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: P) {
  const a = areaBySlug((await params).slug);
  if (!a) return {};
  return pageMeta({ title: `تمريض منزلي في ${a.name}: ممرض لحد البيت`, path: `/areas/${a.slug}`,
    description: `ممرض مرخّص أو مساعد تمريض يجيلك البيت في ${a.name}${a.alt?.length ? ` و${a.alt.slice(0, 2).join(" و")}` : ""}: حقن ومحاليل، غيار جروح، قسطرة، رعاية مسنين وشيفتات. احجز من الموقع أو بالشات وتابع الزيارة لحد بابك.` });
}

export default async function AreaPage({ params }: P) {
  const a = areaBySlug((await params).slug);
  if (!a) notFound();
  const near = a.near.map(areaBySlug).filter((x): x is NonNullable<typeof x> => !!x);
  const path = `/areas/${a.slug}`;
  const places = [a.name, ...(a.alt || [])];
  const ask = `عايز ممرض في ${a.name}`;
  const faq = [
    { q: `بتغطوا ${a.name}؟`, a: `أيوه، بنغطي ${places.join(" و")}. اكتب العنوان أو ابعت اللوكيشن وإنت بتطلب.` },
    { q: "الممرض بييجي في قد إيه؟", a: `الطلب بيروح لأقرب ممرضين متاحين لعنوانك في ${a.name}. تقدر تطلب في أقرب وقت أو تحدد ميعاد، وأول ما ممرض يتأكد هتعرف اسمه وتتابعه لحد بابك.` },
    { q: "الخدمة بكام؟", a: "السعر على حسب حالة المريض. ابعت طلبك من الموقع أو الشات، ومختص بيراجع الحالة ويبعتلك السعر النهائي على واتساب قبل أي دفع." },
    { q: "ينفع ممرضة ست؟", a: "أيوه، اكتب ده وإنت بتطلب وهنراعيه." },
  ];
  const jsonLd = [
    { "@context": "https://schema.org", "@type": "Service", name: `تمريض منزلي في ${a.name}`, url: SITE_URL + path, serviceType: "Home nursing", provider, areaServed: { "@type": "Place", name: `${a.name}، ${a.gov}` } },
    faqLd(faq), crumbsLd([{ name: `تمريض منزلي في ${a.name}`, path }]),
  ];
  return (
    <SiteShell chatText={ask} jsonLd={jsonLd}>
      <div className="st-top"><div className="lp-wrap">
        <Crumbs items={[{ t: a.gov, href: "/#areas" }, { t: a.name }]} />
        <h1>تمريض منزلي في {a.name}</h1>
        <p className="lp-lead">ممرض مرخّص أو مساعد تمريض يجيلك البيت في {places.join(" و")}. تعرف السعر قبل الدفع، وتتابع الزيارة لحد بابك.</p>
        <div className="lp-cta"><Link href="/book" className="btn btn-primary lp-big">اطلب ممرض في {a.name}</Link><ChatButton className="btn lp-big" text={ask}>احجز بالشات</ChatButton></div>
      </div></div>
      <section className="lp-wrap st-sec"><h2>الخدمات المتاحة في {a.name}</h2>
        <div className="st-needs">{SERVICE_PAGES.map((p) => <Link key={p.slug} href={`/services/${p.slug}`}><span className="st-ic"><Icon name={SERVICE_ICON[p.slug] ?? "hands"} /></span><b>{p.title}</b></Link>)}</div>
      </section>
      <section className="st-band"><div className="lp-wrap"><h2>إيه اللي بيفرق معاك</h2><div className="st-why">{ADVANTAGES.slice(0, 3).map((x) => <div key={x.t}><span className="st-ic"><Icon name={x.icon} /></span><h3>{x.t}</h3><p>{x.d}</p></div>)}</div></div></section>
      <section className="lp-wrap st-sec st-split"><div><h2>أسئلة أهالي {a.name}</h2></div><Faq list={faq} /></section>
      {near.length > 0 && <section className="lp-wrap st-sec"><h2>مناطق قريبة من {a.name}</h2><div className="st-chips">{near.map((n) => <Link key={n.slug} href={`/areas/${n.slug}`}>تمريض منزلي في {n.name}</Link>)}</div></section>}
      <CtaBand title={`محتاج ممرض في ${a.name}؟`} text="احكيلنا الحالة والميعاد، ونبعتلك السعر قبل أي دفع." chatText={ask} />
    </SiteShell>
  );
}
