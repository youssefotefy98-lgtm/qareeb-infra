import Link from "next/link";
import { notFound } from "next/navigation";
import ChatWidget from "@/components/customer/ChatWidget";
import ChatButton from "@/components/customer/ChatButton";
import { publicCatalog, publicPackages } from "@/lib/public-data";
import PackageCards from "@/components/customer/PackageCards";
import { GENERAL_FAQ, NOT_INCLUDED, SERVICE_PAGES } from "@/lib/services-content";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = SERVICE_PAGES.find((x) => x.slug === slug);
  if (!p) return {};
  return {
    title: `${p.seoTitle} | قريب`, description: p.summary,
    alternates: { canonical: `${SITE_URL}/services/${p.slug}` },
    openGraph: { title: p.seoTitle, description: p.summary, url: `${SITE_URL}/services/${p.slug}`, locale: "ar_EG", type: "website", siteName: "قريب" },
  };
}

const KIND: Record<string, string> = { quick: "زيارة", shift_12: "شيفت 12 ساعة", shift_24: "شيفت 24 ساعة" };

export default async function ServicePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = SERVICE_PAGES.find((x) => x.slug === slug);
  if (!p) notFound();
  const [{ services }, allPackages] = await Promise.all([publicCatalog(), publicPackages()]);
  const list = services.filter((s) => p.match(s.name_ar));
  const pkgs = allPackages.filter((x) => list.some((s) => s.id === x.service_id));
  const others = SERVICE_PAGES.filter((x) => x.slug !== p.slug);
  const faq = [...p.faq, ...GENERAL_FAQ.slice(0, 3)];
  const url = `${SITE_URL}/services/${p.slug}`;

  const jsonLd = [
    {
      "@context": "https://schema.org", "@type": "Service", name: p.title, description: p.summary, url,
      serviceType: "Home nursing", provider: { "@id": `${SITE_URL}/#org`, "@type": "MedicalBusiness", name: "قريب", url: SITE_URL },
      areaServed: [{ "@type": "City", name: "القاهرة" }, { "@type": "City", name: "الجيزة" }],
    },
    { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
    { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
      { "@type": "ListItem", position: 1, name: "قريب", item: SITE_URL },
      { "@type": "ListItem", position: 2, name: p.title, item: url },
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
          <h1>{p.title}</h1>
          <p className="lp-lead">{p.summary}</p>
          <div className="lp-cta">
            <Link href={list[0] ? `/book?service=${list[0].id}` : "/book"} className="btn btn-primary lp-big">اطلب الخدمة دي</Link>
          </div>
        </div>
      </header>

      <section className="lp-wrap lp-section">
        <h2>السعر على حسب حالة المريض</h2>
        <p className="muted">مفيش حالتين زي بعض: نوع العلاج، والمدة، والأجهزة اللي عند المريض بتفرق. احكيلنا الحالة في الشات وهتعرف السعر المبدئي على طول، والسعر النهائي بيوصلك على واتساب بعد ما مختص يراجع الحالة، وقبل أي دفع.</p>
        {list.length > 0 && (
          <div className="row" style={{ flexWrap: "wrap", gap: 8, margin: "10px 0" }}>
            {list.map((s) => <Link key={s.id} href={`/book?service=${s.id}`} className="chip" style={{ padding: "8px 12px" }}>{s.name_ar} · {KIND[s.kind] || ""}</Link>)}
          </div>
        )}
        <ChatButton text={`عايز أعرف سعر ${p.title}`}>اعرف السعر في الشات</ChatButton>
      </section>

      {pkgs.length > 0 && (
        <section className="lp-wrap lp-section" id="packages">
          <h2>باقات بخصم</h2>
          <p className="muted">لو محتاج الخدمة دي كذا يوم، الباقة أوفر.</p>
          <PackageCards list={pkgs} />
        </section>
      )}

      <section className="lp-wrap lp-section lp-cols">
        <div><h2>الخدمة بتشمل إيه</h2><ul className="lp-when">{p.includes.map((x) => <li key={x}>{x}</li>)}</ul></div>
        <div><h2>مناسبة لمين</h2><ul className="lp-when">{p.forWho.map((x) => <li key={x}>{x}</li>)}</ul></div>
      </section>

      <section className="lp-wrap lp-section lp-cols">
        <div><h2>جهّز قبل الزيارة</h2><ul className="lp-when">{p.prepare.map((x) => <li key={x}>{x}</li>)}</ul></div>
        {NOT_INCLUDED[p.slug] && <div><h2>الخدمة دي مش بتشمل</h2><ul className="lp-when lp-not">{NOT_INCLUDED[p.slug].map((x) => <li key={x}>{x}</li>)}</ul></div>}
      </section>

      <section className="lp-wrap lp-section">
        <h2>أسئلة عن {p.title}</h2>
        <div className="lp-faq">{faq.map((f, i) => <details key={f.q} className="lp-q" open={i === 0}><summary>{f.q}</summary><p>{f.a}</p></details>)}</div>
      </section>

      <section className="lp-wrap lp-section">
        <h2>خدمات تانية</h2>
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>{others.map((o) => <Link key={o.slug} href={`/services/${o.slug}`} className="chip" style={{ padding: "8px 12px" }}>{o.title}</Link>)}</div>
      </section>

      <footer className="lp-foot"><div className="lp-wrap row-between" style={{ flexWrap: "wrap", gap: 10 }}>
        <span>© قريب {new Date().getFullYear()}</span>
        <div className="row" style={{ gap: 16 }}><Link href="/terms">الشروط</Link><Link href="/privacy">الخصوصية</Link></div>
      </div></footer>
      <div className="lp-sticky"><Link href={list[0] ? `/book?service=${list[0].id}` : "/book"} className="btn btn-primary lp-big">اطلب الخدمة</Link></div>
      <ChatWidget />
    </div>
  );
}
