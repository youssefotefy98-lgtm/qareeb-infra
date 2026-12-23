import Link from "next/link";
import ChatWidget from "@/components/customer/ChatWidget";
import ChatButton from "@/components/customer/ChatButton";
import { DISCHARGE, DISCHARGE_CASES, DISCHARGE_PREPARE, WORRIES } from "@/lib/marketing";
import { SERVICE_PAGES } from "@/lib/services-content";
import { SITE_URL } from "@/lib/site";

const URL = `${SITE_URL}/after-hospital`;
const TITLE = "رعاية تمريضية في البيت بعد الخروج من المستشفى";

export const metadata = {
  title: `${TITLE} | قريب`,
  description: "خارج من المستشفى؟ ابعت تقرير الخروج وإحنا نرتب ممرض أو مساعد تمريض أو رعاية مركزة في البيت بخطة الطبيب من أول يوم، مع تقرير بعد كل زيارة. القاهرة والجيزة.",
  alternates: { canonical: URL },
  openGraph: { title: TITLE, url: URL, locale: "ar_EG", type: "website", siteName: "قريب" },
};

// the services a family usually needs after a hospital stay
const FIT = ["injections-iv", "wound-care", "urinary-catheter", "nursing-shifts", "icu-at-home", "patient-care-aide"];

export default function AfterHospital() {
  const faq = WORRIES.slice(0, 4);
  const jsonLd = [
    { "@context": "https://schema.org", "@type": "Service", name: TITLE, url: URL, serviceType: "Home nursing after hospital discharge",
      provider: { "@id": `${SITE_URL}/#org`, "@type": "MedicalBusiness", name: "قريب", url: SITE_URL },
      areaServed: [{ "@type": "City", name: "القاهرة" }, { "@type": "City", name: "الجيزة" }] },
    { "@context": "https://schema.org", "@type": "HowTo", name: "إزاي ترتب رعاية المريض في البيت بعد المستشفى",
      step: DISCHARGE.map((s, i) => ({ "@type": "HowToStep", position: i + 1, name: s.t, text: s.d })) },
    { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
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
          <h1>خارج من المستشفى؟<br />الرعاية مكمّلة في البيت</h1>
          <p className="lp-lead">ابعتلنا تقرير الخروج، ومختص من قريب يراجعه ويرتب الممرض المناسب لخطة الطبيب قبل ما توصلوا البيت. ومن أول يوم، تقرير بعد كل زيارة.</p>
          <div className="lp-cta">
            <ChatButton className="btn btn-primary lp-big" text="المريض خارج من المستشفى وعايز ممرض في البيت">ابعت الحالة في الشات</ChatButton>
            <Link href="/book" className="btn lp-big lp-ghost">اطلب ممرض</Link>
          </div>
        </div>
      </header>

      <section className="lp-wrap lp-section">
        <h2>من المستشفى للبيت، خطوة بخطوة</h2>
        <ol className="lp-steps lp-steps-sm">
          {DISCHARGE.map((x, i) => <li key={x.t}><span className="lp-num">{i + 1}</span><div><b>{x.t}</b><p>{x.d}</p></div></li>)}
        </ol>
      </section>

      <section className="lp-wrap lp-section lp-cols">
        <div><h2>حالات بنتابعها كتير</h2><ul className="lp-when">{DISCHARGE_CASES.map((x) => <li key={x}>{x}</li>)}</ul></div>
        <div><h2>جهّز قبل الخروج</h2><ul className="lp-when">{DISCHARGE_PREPARE.map((x) => <li key={x}>{x}</li>)}</ul></div>
      </section>

      <section className="lp-wrap lp-section">
        <h2>الخدمات اللي ممكن المريض يحتاجها</h2>
        <div className="lp-svc">
          {SERVICE_PAGES.filter((p) => FIT.includes(p.slug)).map((p) => (
            <Link key={p.slug} href={`/services/${p.slug}`} className="lp-svc-card"><b>{p.title}</b><p>{p.summary}</p><span className="lp-price">اعرف التفاصيل ←</span></Link>
          ))}
        </div>
        <p className="muted small" style={{ marginTop: 10 }}>الأجهزة والأدوية والمستلزمات بتكون عند المريض بروشتة الطبيب، والممرض بيتعامل معاها ويتابعها. قريب مش خدمة طوارئ: لو المريض في خطر كلم الإسعاف 123.</p>
      </section>

      <section className="lp-wrap lp-section">
        <h2>أسئلة العيلة</h2>
        <div className="lp-faq">{faq.map((f, i) => <details key={f.q} className="lp-q" open={i === 0}><summary>{f.q}</summary><p>{f.a}</p></details>)}</div>
      </section>

      <section className="lp-wrap lp-section">
        <div className="lp-band">
          <div><b>المريض خارج قريب؟</b><p>ابعت تقرير الخروج دلوقتي، ونرتب كل حاجة قبل ما توصلوا.</p></div>
          <ChatButton className="btn btn-primary lp-big" text="المريض خارج من المستشفى وعايز ممرض في البيت">ابعت الحالة</ChatButton>
        </div>
      </section>

      <footer className="lp-foot"><div className="lp-wrap row-between" style={{ flexWrap: "wrap", gap: 10 }}>
        <span>© قريب {new Date().getFullYear()}</span>
        <div className="row" style={{ gap: 16 }}><Link href="/">الرئيسية</Link><Link href="/terms">الشروط</Link><Link href="/privacy">الخصوصية</Link></div>
      </div></footer>
      <ChatWidget />
    </div>
  );
}
