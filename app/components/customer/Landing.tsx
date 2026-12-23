import Link from "next/link";
import { PKG_GROUPS, pct, type Pkg } from "@/lib/packages";
import ChatWidget from "@/components/customer/ChatWidget";
import { money, waLink } from "@/lib/format";
import { GENERAL_FAQ, SERVICE_PAGES } from "@/lib/services-content";
import type { PublicService } from "@/lib/public-data";
import { SITE_URL } from "@/lib/site";

const STANDARDS = [
  { t: "اختيار صارم للممرضين", d: "ترخيص مزاولة وكارنيه نقابة ساري، وانترفيو واختبار عملي قبل أول زيارة. ومحدش بيستلم طلب قبل ما ورقه يتراجع." },
  { t: "أقرب ممرض متاح ليك", d: "السيستم بيختار الممرض الأقرب لعنوانك والمتاح في ميعادك، فبيوصل أسرع ومن غير لف." },
  { t: "متابعة لحد باب البيت", d: "لينك واحد تعرف منه مين جاي، وإمتى اتحرك، وإمتى وصل، وإمتى خلص." },
  { t: "تقرير لكل زيارة", d: "القياسات والعلاج والملاحظات بتتسجل في ملف المريض بعد كل زيارة، والشيفتات بتتسلّم مكتوب." },
  { t: "أسعار واضحة", d: "السعر بيظهر قبل ما تأكد، وبتأكد حجزك بعربون بسيط بالإنستاباي أو المحفظة، من غير رسوم مخفية." },
  { t: "فريق إدارة معاك", d: "فريق قريب بيتابع كل زيارة من أولها لآخرها، والممرض عنده زرار طوارئ بيوصلنا في ثانية." },
];
const STEPS = [
  { t: "اطلب في دقيقتين", d: "من الموقع أو الشات: الخدمة، والعنوان، والميعاد. من غير تسجيل حساب." },
  { t: "بنبعت لأقرب ممرض", d: "الطلب بيروح لأقرب ممرضين متاحين، وأول ما واحد يأكد بنبلغك مين جاي." },
  { t: "الزيارة والتقرير", d: "تتابع الممرض لحد بابك، وبعد الزيارة بيتسجل التقرير وتقيّم الخدمة." },
];
const WHEN = [
  "بعد الخروج من المستشفى والمريض محتاج حقن أو محاليل أو غيار",
  "كبير سن صعب ينزل لعيادة أو مستشفى",
  "قرح فراش أو جرح سكر محتاج غيار منتظم",
  "قسطرة بولية محتاجة تتغير",
  "مريض طريح الفراش محتاج عناية شخصية يومية",
  "متابعة بعد عملية كبيرة بشيفت 12 أو 24 ساعة",
];

export default function Landing({ services, whatsapp, refCode, packages = [] }: { services: PublicService[]; whatsapp: string | null; refCode?: string | null; packages?: Pkg[] }) {
  const book = (extra = "") => {
    const q = [refCode ? `ref=${encodeURIComponent(refCode)}` : "", extra].filter(Boolean).join("&");
    return `/book${q ? `?${q}` : ""}`;
  };
  const pages = SERVICE_PAGES.map((p) => {
    const list = services.filter((s) => p.match(s.name_ar));
    const prices = list.map((s) => s.price).filter((x): x is number => x != null && x > 0);
    return { ...p, list, from: prices.length ? Math.min(...prices) : null };
  });
  const shown = pages.some((p) => p.list.length) ? pages.filter((p) => p.list.length) : pages;
  const quickPrices = services.filter((s) => s.kind === "quick" && s.price).map((s) => s.price!);
  const minQuick = quickPrices.length ? Math.min(...quickPrices) : null;
  const waHref = waLink(whatsapp, "السلام عليكم، عايز أستفسر عن خدمة تمريض في البيت");

  const jsonLd = [
    {
      "@context": "https://schema.org", "@type": ["MedicalBusiness", "LocalBusiness"], "@id": `${SITE_URL}/#org`,
      name: "قريب", alternateName: "Qareeb Home Nursing", url: SITE_URL, logo: `${SITE_URL}/icon.svg`, image: `${SITE_URL}/icon.svg`,
      description: "خدمة تمريض منزلي: ممرضين مرخصين لحقن ومحاليل، غيار جروح، تركيب كانيولا وقسطرة، مساعد تمريض، ورعاية مسنين وشيفتات تمريض 12 و24 ساعة في البيت.",
      medicalSpecialty: "Nursing", priceRange: "EGP", currenciesAccepted: "EGP", paymentAccepted: "Cash, InstaPay",
      areaServed: [{ "@type": "City", name: "القاهرة" }, { "@type": "City", name: "الجيزة" }],
      ...(whatsapp ? { telephone: whatsapp } : {}),
      hasOfferCatalog: {
        "@type": "OfferCatalog", name: "خدمات التمريض المنزلي",
        itemListElement: services.filter((s) => s.price).map((s) => ({
          "@type": "Offer", price: s.price, priceCurrency: "EGP",
          itemOffered: { "@type": "Service", name: s.name_ar, url: `${SITE_URL}/services/${SERVICE_PAGES.find((p) => p.match(s.name_ar))?.slug ?? ""}` },
        })),
      },
    },
    { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: GENERAL_FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
  ];

  return (
    <div className="lp">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <header className="lp-hero">
        <div className="lp-wrap">
          <nav className="lp-nav">
            <Link href="/" className="row" style={{ gap: 10, color: "#fff" }}>
              <img src="/logo-mark.svg" alt="قريب" width={40} height={40} className="lp-logo" />
              <b style={{ fontSize: 22 }}>قريب</b>
            </Link>
            <div className="row" style={{ gap: 8 }}>
              <Link href="#services" className="btn btn-sm lp-ghost lp-hide-m">الخدمات</Link>
              <Link href="/packages" className="btn btn-sm lp-ghost lp-hide-m">الباقات</Link>
              {waHref && <a className="btn btn-sm lp-ghost" href={waHref} target="_blank" rel="noreferrer">واتساب</a>}
            </div>
          </nav>
          <h1>رعاية تمريضية في بيتك<br />بمعايير احترافية</h1>
          <p className="lp-lead">ممرضين مرخصين ومتراجعين بيجولك البيت: حقن ومحاليل، غيار جروح، كانيولا وقسطرة، ومرافقة المرضى وكبار السن. بتحجز في دقيقتين، وتأكده بعربون بسيط، وتتابع الممرض لحد بابك.</p>
          <div className="lp-cta">
            <Link href={book()} className="btn btn-primary lp-big">اطلب ممرض دلوقتي</Link>
            <Link href="#services" className="btn lp-big lp-ghost">الخدمات والأسعار</Link>
          </div>
          {minQuick && <div className="lp-hint">الزيارة تبدأ من {money(minQuick)} · تأكيد الحجز بعربون</div>}
        </div>
      </header>

      <section className="lp-wrap lp-section" aria-label="معايير قريب">
        <div className="lp-grid3">
          {STANDARDS.map((x) => <div key={x.t} className="lp-card"><b>{x.t}</b><p>{x.d}</p></div>)}
        </div>
      </section>

      <section className="lp-wrap lp-section" id="services">
        <h2>خدمات التمريض المنزلي</h2>
        <p className="muted">كل خدمة بسعر ثابت بيظهر قبل ما تأكد الطلب.</p>
        <div className="lp-svc">
          {shown.map((p) => (
            <Link key={p.slug} href={`/services/${p.slug}`} className="lp-svc-card">
              <b>{p.title}</b>
              <p>{p.summary}</p>
              <span className="lp-price">{p.from ? `يبدأ من ${money(p.from)}` : "اعرف التفاصيل"} ←</span>
            </Link>
          ))}
        </div>
      </section>

      {packages.length > 0 && (
        <section className="lp-wrap lp-section" id="packages">
          <h2>باقات بخصم لحد {pct(Math.max(...packages.map((p) => p.discount)))}</h2>
          <p className="muted">لو المريض محتاج رعاية كذا يوم: مساعد تمريض، هوم شيفت، رعاية مركزة في البيت، أو كورس علاج.</p>
          <div className="lp-svc">
            {PKG_GROUPS.filter((g) => packages.some((p) => p.grp === g.key)).map((g) => {
              const items = packages.filter((p) => p.grp === g.key);
              const best = Math.max(...items.map((p) => p.discount));
              const from = Math.min(...items.map((p) => p.unit_price));
              return (
                <Link key={g.key} href={`/packages${refCode ? `?ref=${encodeURIComponent(refCode)}` : ""}#${g.key}`} className="lp-svc-card">
                  <span className="pk-save" style={{ alignSelf: "flex-start" }}>خصم لحد {pct(best)}</span>
                  <b>{g.title}</b>
                  <p>{g.sub}</p>
                  <span className="lp-price">من {money(from)} {items.every((p) => p.kind === "quick") ? "للجلسة" : "لليوم"} ←</span>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      <section className="lp-wrap lp-section">
        <h2>إزاي بتشتغل قريب</h2>
        <ol className="lp-steps">
          {STEPS.map((x, i) => <li key={x.t}><span className="lp-num">{i + 1}</span><div><b>{x.t}</b><p>{x.d}</p></div></li>)}
        </ol>
      </section>

      <section className="lp-wrap lp-section">
        <h2>إمتى تحتاج ممرض في البيت؟</h2>
        <ul className="lp-when">{WHEN.map((w) => <li key={w}>{w}</li>)}</ul>
        <p className="muted small">قريب مش خدمة طوارئ. لو المريض في خطر كلم الإسعاف 123 فوراً.</p>
      </section>

      <section className="lp-wrap lp-section">
        <h2>أسئلة بتتسأل كتير</h2>
        <div className="lp-faq">
          {GENERAL_FAQ.map((f, i) => (
            <details key={f.q} className="lp-q" open={i === 0}><summary>{f.q}</summary><p>{f.a}</p></details>
          ))}
        </div>
      </section>

      <section className="lp-wrap lp-section">
        <div className="lp-band">
          <div><b>محتاج ممرض النهارده؟</b><p>اطلب دلوقتي، وأقرب ممرض متاح هيأكد معاك.</p></div>
          <Link href={book()} className="btn btn-primary lp-big">اطلب ممرض</Link>
        </div>
      </section>

      <footer className="lp-foot">
        <div className="lp-wrap lp-foot-grid">
          <div><b>قريب</b><p className="small">رعاية تمريضية منزلية بممرضين مرخصين.</p></div>
          <div><b className="small">الخدمات</b>{shown.map((p) => <Link key={p.slug} href={`/services/${p.slug}`}>{p.title}</Link>)}</div>
          <div><b className="small">قريب</b><Link href="/book">اطلب ممرض</Link><Link href="/packages">الباقات</Link><Link href="/join">اشتغل معانا</Link><Link href="/terms">الشروط</Link><Link href="/privacy">الخصوصية</Link><Link href="/login">دخول فريق قريب</Link></div>
        </div>
        <div className="lp-wrap small" style={{ marginTop: 14 }}>© قريب {new Date().getFullYear()}</div>
      </footer>

      <div className="lp-sticky"><Link href={book()} className="btn btn-primary lp-big">اطلب ممرض</Link></div>
      <ChatWidget />
    </div>
  );
}
