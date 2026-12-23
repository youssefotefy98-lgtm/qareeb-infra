import Link from "next/link";
import ChatWidget from "@/components/customer/ChatWidget";
import ChatButton from "@/components/customer/ChatButton";
import PackageCards from "@/components/customer/PackageCards";
import { PKG_GROUPS, pct } from "@/lib/packages";
import { publicPackages } from "@/lib/public-data";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "باقات تمريض منزلي ومساعد تمريض ورعاية مركزة في البيت بخصم | قريب",
  description: "باقات أسبوعية وشهرية لمساعد تمريض، وهوم شيفت تمريض 12 و24 ساعة، ورعاية مركزة ICU في البيت، وكورسات حقن وغيار جروح، بخصم يوصل لـ 20%. السعر على حسب حالة المريض، اعرفه من الشات.",
  alternates: { canonical: `${SITE_URL}/packages` },
};

export default async function PackagesPage({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const [{ ref }, list] = await Promise.all([searchParams, publicPackages()]);
  const jsonLd = {
    "@context": "https://schema.org", "@type": "OfferCatalog", name: "باقات قريب للتمريض المنزلي", url: `${SITE_URL}/packages`,
    itemListElement: list.map((p) => ({
      "@type": "Offer", name: p.name_ar, url: `${SITE_URL}/book?package=${p.slug}`,
      description: `${p.sessions} ${p.kind === "quick" ? "جلسة" : "يوم"} بخصم ${pct(p.discount)}`,
      itemOffered: { "@type": "Service", name: p.service, provider: { "@id": `${SITE_URL}/#org` } },
    })),
  };
  return (
    <div className="lp">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <header className="lp-hero lp-hero-sm">
        <div className="lp-wrap">
          <nav className="lp-nav">
            <Link href={ref ? `/?ref=${encodeURIComponent(ref)}` : "/"} className="row" style={{ color: "#fff", gap: 10 }}>
              <img src="/logo-mark.svg" alt="قريب" width={36} height={36} className="lp-logo" /><b>قريب</b>
            </Link>
          </nav>
          <h1>باقات الرعاية في البيت</h1>
          <p className="lp-lead">لما المريض محتاج رعاية كذا يوم، الباقة بتوفّر عليك لحد {pct(Math.max(0, ...list.map((p) => p.discount)))}، ونفس الممرض بيكمل معاك على قد ما نقدر. السعر بيتحدد على حسب حالة المريض، وبتدفع أسبوع بأسبوع.</p>
          <div className="lp-cta">
            {PKG_GROUPS.filter((g) => list.some((p) => p.grp === g.key)).map((g) => (
              <a key={g.key} href={`#${g.key}`} className="btn btn-sm lp-ghost">{g.title}</a>
            ))}
          </div>
        </div>
      </header>
      {PKG_GROUPS.map((g) => {
        const items = list.filter((p) => p.grp === g.key);
        if (!items.length) return null;
        return (
          <section key={g.key} id={g.key} className="lp-wrap lp-section">
            <h2>{g.title}</h2>
            <p className="muted">{g.sub}</p>
            <PackageCards list={items} refCode={ref} />
          </section>
        );
      })}
      <section className="lp-wrap lp-section">
        <h2>إزاي الباقة بتشتغل؟</h2>
        <ol className="lp-steps">
          <li><span className="lp-num">1</span><div><b>تختار الباقة وأول يوم</b><p>الجلسات أو الشيفتات بتتوزع تلقائياً على الأيام اللي بعده بنفس الميعاد.</p></div></li>
          <li><span className="lp-num">2</span><div><b>بنراجع الحالة ونبعتلك السعر</b><p>مختص بيراجع حالة المريض ويبعتلك السعر النهائي على واتساب. بعدها تدفع أول أسبوع بالإنستاباي أو المحفظة، والباقي أسبوع بأسبوع وهنفكرك قبلها.</p></div></li>
          <li><span className="lp-num">3</span><div><b>تتابع كل جلسة</b><p>من لينك المتابعة: الممرض اتحرك ووصل، وتقرير مكتوب بعد كل جلسة.</p></div></li>
        </ol>
        <ChatButton text="عايز أعرف سعر باقة">اعرف سعر الباقة في الشات</ChatButton>
        <p className="small muted" style={{ marginTop: 12 }}>لو حبيت توقف الباقة، الجلسات اللي ماتنفذتش فلوسها بترجعلك حسب <Link href="/terms#refunds">سياسة الإلغاء والاسترداد</Link>. الأدوية والمستلزمات بتكون عند المريض.</p>
      </section>
      <ChatWidget />
    </div>
  );
}
