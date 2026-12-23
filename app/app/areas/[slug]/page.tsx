import Link from "next/link";
import { notFound } from "next/navigation";
import ChatWidget from "@/components/customer/ChatWidget";
import ChatButton from "@/components/customer/ChatButton";
import { AREAS, areaBySlug } from "@/lib/areas";
import { ADVANTAGES } from "@/lib/marketing";
import { SERVICE_PAGES } from "@/lib/services-content";
import { SITE_URL } from "@/lib/site";

export const dynamicParams = false;
export const generateStaticParams = () => AREAS.map((a) => ({ slug: a.slug }));

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const a = areaBySlug((await params).slug);
  if (!a) return {};
  const title = `تمريض منزلي في ${a.name}: ممرض ومساعد تمريض لحد البيت`;
  const description = `ممرض مرخّص أو مساعد تمريض يجيلك البيت في ${a.name}${a.alt?.length ? ` و${a.alt.slice(0, 2).join(" و")}` : ""}: حقن ومحاليل، غيار جروح، كانيولا وقسطرة، رعاية مسنين وشيفتات ورعاية مركزة. تابع الممرض لحد بابك.`;
  const url = `${SITE_URL}/areas/${a.slug}`;
  return { title: `${title} | قريب`, description, alternates: { canonical: url },
    openGraph: { title, description, url, locale: "ar_EG", type: "website", siteName: "قريب" } };
}

export default async function AreaPage({ params }: { params: Promise<{ slug: string }> }) {
  const a = areaBySlug((await params).slug);
  if (!a) notFound();
  const near = a.near.map(areaBySlug).filter((x): x is NonNullable<typeof x> => !!x);
  const url = `${SITE_URL}/areas/${a.slug}`;
  const places = [a.name, ...(a.alt || [])];
  const faq = [
    { q: `بتغطوا ${a.name}؟`, a: `أيوه، بنغطي ${places.join(" و")}، وكل أحياء ${a.gov}. اكتب العنوان أو ابعت اللوكيشن وإنت بتطلب.` },
    { q: "الممرض بييجي في قد إيه؟", a: `الطلب بيروح لأقرب ممرضين متاحين لعنوانك في ${a.name}. تقدر تطلب في أقرب وقت أو تحدد ميعاد، وأول ما ممرض يأكد هتعرف اسمه وتتابعه لحد بابك.` },
    { q: "الخدمة بكام؟", a: "السعر على حسب حالة المريض. احكيلنا الحالة في الشات وهتعرف السعر المبدئي على طول، والنهائي بيوصلك قبل أي دفع." },
    { q: "ينفع ممرضة ست؟", a: "أيوه، اكتب ده وإنت بتطلب وهنراعيه." },
  ];
  const jsonLd = [
    { "@context": "https://schema.org", "@type": "Service", name: `تمريض منزلي في ${a.name}`, url, serviceType: "Home nursing",
      provider: { "@id": `${SITE_URL}/#org`, "@type": "MedicalBusiness", name: "قريب", url: SITE_URL },
      areaServed: { "@type": "Place", name: `${a.name}، ${a.gov}` } },
    { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
    { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
      { "@type": "ListItem", position: 1, name: "قريب", item: SITE_URL },
      { "@type": "ListItem", position: 2, name: a.gov, item: `${SITE_URL}/#areas` },
      { "@type": "ListItem", position: 3, name: a.name, item: url },
    ] },
  ];
  return (
    <div className="lp">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <header className="lp-hero lp-hero-sm">
        <div className="lp-wrap">
          <nav className="lp-nav">
            <Link href="/" className="row" style={{ gap: 10, color: "#fff" }}>
              <img src="/logo-mark.svg" alt="قريب" width={36} height={36} className="lp-logo" /><b style={{ fontSize: 20 }}>قريب</b>
            </Link>
            <Link href="/#services" className="btn btn-sm lp-ghost">كل الخدمات</Link>
          </nav>
          <div className="lp-crumbs"><Link href="/">قريب</Link> › <Link href="/#areas">{a.gov}</Link> › {a.name}</div>
          <h1>تمريض منزلي في {a.name}</h1>
          <p className="lp-lead">ممرضين مرخصين ومساعدين تمريض متراجعين بيجولك البيت في {places.join(" و")}. الطلب بيروح لأقرب ممرض متاح لعنوانك، وتتابعه لحد بابك.</p>
          <div className="lp-cta">
            <Link href="/book" className="btn btn-primary lp-big">اطلب ممرض في {a.name}</Link>
            <ChatButton className="btn lp-big lp-ghost" text={`عايز ممرض في ${a.name}`}>اعرف السعر في الشات</ChatButton>
          </div>
        </div>
      </header>

      <section className="lp-wrap lp-section">
        <h2>الخدمات في {a.name}</h2>
        <div className="lp-svc">
          {SERVICE_PAGES.map((p) => (
            <Link key={p.slug} href={`/services/${p.slug}`} className="lp-svc-card"><b>{p.title}</b><p>{p.summary}</p><span className="lp-price">اعرف التفاصيل ←</span></Link>
          ))}
        </div>
      </section>

      <section className="lp-wrap lp-section">
        <h2>ليه قريب</h2>
        <div className="lp-svc">{ADVANTAGES.slice(0, 4).map((x) => <div key={x.t} className="lp-card"><span className="lp-icon" aria-hidden>{x.icon}</span><b>{x.t}</b><p>{x.d}</p></div>)}</div>
      </section>

      <section className="lp-wrap lp-section">
        <div className="lp-band">
          <div><b>خارج من المستشفى في {a.name}؟</b><p>ابعت تقرير الخروج ونرتب الممرض قبل ما توصلوا البيت.</p></div>
          <Link href="/after-hospital" className="btn btn-primary">إزاي بنرتبها ←</Link>
        </div>
      </section>

      <section className="lp-wrap lp-section">
        <h2>أسئلة أهالي {a.name}</h2>
        <div className="lp-faq">{faq.map((f, i) => <details key={f.q} className="lp-q" open={i === 0}><summary>{f.q}</summary><p>{f.a}</p></details>)}</div>
      </section>

      {near.length > 0 && (
        <section className="lp-wrap lp-section">
          <h2>مناطق قريبة من {a.name}</h2>
          <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
            {near.map((n) => <Link key={n.slug} href={`/areas/${n.slug}`} className="chip" style={{ padding: "8px 12px" }}>تمريض منزلي في {n.name}</Link>)}
          </div>
        </section>
      )}

      <footer className="lp-foot"><div className="lp-wrap row-between" style={{ flexWrap: "wrap", gap: 10 }}>
        <span>© قريب {new Date().getFullYear()}</span>
        <div className="row" style={{ gap: 16 }}><Link href="/">الرئيسية</Link><Link href="/terms">الشروط</Link><Link href="/privacy">الخصوصية</Link></div>
      </div></footer>
      <div className="lp-sticky"><Link href="/book" className="btn btn-primary lp-big">اطلب ممرض</Link></div>
      <ChatWidget />
    </div>
  );
}
