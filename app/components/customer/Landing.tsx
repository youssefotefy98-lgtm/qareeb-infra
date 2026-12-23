import Link from "next/link";
import { PKG_GROUPS, pct } from "@/lib/packages";
import ChatWidget from "@/components/customer/ChatWidget";
import ChatButton from "@/components/customer/ChatButton";
import { waLink } from "@/lib/format";
import { GENERAL_FAQ, SERVICE_PAGES } from "@/lib/services-content";
import type { PublicPkg, PublicService, Review, Stats } from "@/lib/public-data";
import { ADVANTAGES, DISCHARGE, WORRIES } from "@/lib/marketing";
import { AREAS } from "@/lib/areas";
import { SITE_URL } from "@/lib/site";

const STEPS = [
  { t: "احكيلنا الحالة", d: "من الموقع أو الشات في دقيقتين: الخدمة، والعنوان، والميعاد، وحالة المريض. من غير تسجيل حساب." },
  { t: "بنراجعها ونبعتلك السعر", d: "مختص بيراجع الحالة ويبعتلك السعر النهائي على واتساب، وبعد موافقتك بتأكد الحجز بعربون بسيط." },
  { t: "أقرب ممرض مناسب بيجيلك", d: "تعرف مين جاي وتتابعه لحد بابك، وبعد الزيارة بيوصلك التقرير وتقيّم الخدمة." },
];
const WHEN = [
  "بعد الخروج من المستشفى والمريض محتاج حقن أو محاليل أو غيار",
  "كبير سن صعب ينزل لعيادة أو مستشفى",
  "قرح فراش أو جرح سكر محتاج غيار منتظم",
  "قسطرة بولية محتاجة تتغير",
  "مريض طريح الفراش محتاج عناية شخصية يومية",
  "متابعة بعد عملية كبيرة بشيفت 12 أو 24 ساعة",
];

// real numbers are shown only once they say something (a launch-week "12 visits" hurts more than it helps)
const SHOW_STATS_FROM = 100;
const SHOW_REVIEWS_FROM = 3;

export default function Landing({ services, whatsapp, refCode, packages = [], reviews = [], stats = null }: {
  services: PublicService[]; whatsapp: string | null; refCode?: string | null; packages?: PublicPkg[]; reviews?: Review[]; stats?: Stats | null;
}) {
  const book = (extra = "") => {
    const q = [refCode ? `ref=${encodeURIComponent(refCode)}` : "", extra].filter(Boolean).join("&");
    return `/book${q ? `?${q}` : ""}`;
  };
  const pages = SERVICE_PAGES.map((p) => ({ ...p, list: services.filter((s) => p.match(s.name_ar)) }));
  const shown = pages.some((p) => p.list.length) ? pages.filter((p) => p.list.length) : pages;
  const showStats = !!stats && stats.visits >= SHOW_STATS_FROM;
  const waHref = waLink(whatsapp, "السلام عليكم، عايز أستفسر عن خدمة تمريض في البيت");

  const jsonLd = [
    {
      "@context": "https://schema.org", "@type": ["MedicalBusiness", "LocalBusiness"], "@id": `${SITE_URL}/#org`,
      name: "قريب", alternateName: "Qareeb Home Nursing", url: SITE_URL, logo: `${SITE_URL}/icon.svg`, image: `${SITE_URL}/icon.svg`,
      description: "خدمة تمريض منزلي: ممرضين مرخصين لحقن ومحاليل، غيار جروح، تركيب كانيولا وقسطرة، مساعد تمريض، ورعاية مسنين وشيفتات تمريض 12 و24 ساعة في البيت.",
      medicalSpecialty: "Nursing", currenciesAccepted: "EGP", paymentAccepted: "Cash, InstaPay",
      areaServed: [{ "@type": "City", name: "القاهرة" }, { "@type": "City", name: "الجيزة" }],
      ...(whatsapp ? { telephone: whatsapp } : {}),
      hasOfferCatalog: {
        "@type": "OfferCatalog", name: "خدمات التمريض المنزلي",
        itemListElement: services.map((s) => ({
          "@type": "Offer",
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
          <p className="lp-lead">ممرضين مرخصين ومتراجعين بيجولك البيت: حقن ومحاليل، غيار جروح، كانيولا وقسطرة، ورعاية مركزة، ومرافقة المرضى وكبار السن. بتحجز في دقيقتين، وتتابع الممرض لحد بابك، وتقرير بعد كل زيارة.</p>
          <div className="lp-cta">
            <Link href={book()} className="btn btn-primary lp-big">اطلب ممرض دلوقتي</Link>
            <ChatButton className="btn lp-big lp-ghost" text="عايز أعرف السعر">اعرف السعر في الشات</ChatButton>
          </div>
          <div className="lp-hint">السعر على حسب حالة المريض · مراجعة الحالة مجاناً قبل أي دفع</div>
        </div>
      </header>

      <section className="lp-wrap lp-section" aria-label="ليه قريب">
        <div className="lp-grid3">
          {ADVANTAGES.map((x) => <div key={x.t} className="lp-card"><span className="lp-icon" aria-hidden>{x.icon}</span><b>{x.t}</b><p>{x.d}</p></div>)}
        </div>
      </section>

      {showStats && (
        <section className="lp-wrap lp-section" aria-label="قريب بالأرقام">
          <div className="lp-stats">
            <div><b>{stats!.visits.toLocaleString("en-US")}</b><span>زيارة خلصت</span></div>
            {stats!.ratings >= 10 && stats!.rating && <div><b>{stats!.rating} ★</b><span>متوسط تقييم العملاء</span></div>}
            <div><b>{stats!.nurses}</b><span>ممرض ومساعد متراجعين</span></div>
          </div>
        </section>
      )}

      <section className="lp-wrap lp-section" id="services">
        <h2>خدمات التمريض المنزلي</h2>
        <p className="muted">اختار الخدمة واعرف بتشمل إيه، ومناسبة لمين، وتجهّز إيه قبل الزيارة.</p>
        <div className="lp-svc">
          {shown.map((p) => (
            <Link key={p.slug} href={`/services/${p.slug}`} className="lp-svc-card">
              <b>{p.title}</b>
              <p>{p.summary}</p>
              <span className="lp-price">اعرف التفاصيل ←</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="lp-wrap lp-section" id="after-hospital">
        <div className="lp-discharge">
          <div>
            <span className="pk-save" style={{ alignSelf: "flex-start" }}>خارج من المستشفى؟</span>
            <h2>من أول يوم في البيت، الرعاية مكمّلة</h2>
            <p className="muted">ابعتلنا تقرير الخروج، وإحنا نرتب الممرض المناسب لخطة الطبيب قبل ما توصلوا.</p>
            <Link href="/after-hospital" className="btn btn-primary">إزاي بنرتبها ←</Link>
          </div>
          <ol className="lp-steps lp-steps-sm">
            {DISCHARGE.slice(0, 3).map((x, i) => <li key={x.t}><span className="lp-num">{i + 1}</span><div><b>{x.t}</b><p>{x.d}</p></div></li>)}
          </ol>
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
              return (
                <Link key={g.key} href={`/packages${refCode ? `?ref=${encodeURIComponent(refCode)}` : ""}#${g.key}`} className="lp-svc-card">
                  <span className="pk-save" style={{ alignSelf: "flex-start" }}>خصم لحد {pct(best)}</span>
                  <b>{g.title}</b>
                  <p>{g.sub}</p>
                  <span className="lp-price">شوف الباقات ←</span>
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
        <h2>قبل ما تدخّل حد غريب بيتك</h2>
        <p className="muted">الأسئلة اللي في بال كل عيلة، وإجابتها بالظبط.</p>
        <div className="lp-faq">
          {WORRIES.map((f, i) => <details key={f.q} className="lp-q" open={i === 0}><summary>{f.q}</summary><p>{f.a}</p></details>)}
        </div>
      </section>

      {reviews.length >= SHOW_REVIEWS_FROM && (
        <section className="lp-wrap lp-section" id="reviews">
          <h2>قالوا عن قريب</h2>
          <p className="muted">تقييمات حقيقية من عملاء بعد زياراتهم.</p>
          <div className="lp-reviews">
            {reviews.map((r, i) => (
              <figure key={i} className="lp-review">
                <div className="lp-stars" aria-label={`${r.stars} من 5`}>{"★".repeat(r.stars)}<span>{"★".repeat(5 - r.stars)}</span></div>
                <blockquote>{r.comment}</blockquote>
                <figcaption>{r.name}{r.area ? ` · ${r.area}` : ""} · <span className="muted">{r.service}</span></figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      <section className="lp-wrap lp-section">
        <h2>إمتى تحتاج ممرض في البيت؟</h2>
        <ul className="lp-when">{WHEN.map((w) => <li key={w}>{w}</li>)}</ul>
        <p className="muted small">قريب مش خدمة طوارئ. لو المريض في خطر كلم الإسعاف 123 فوراً.</p>
      </section>

      <section className="lp-wrap lp-section" id="areas">
        <h2>بنغطي القاهرة والجيزة</h2>
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          {AREAS.map((a) => <Link key={a.slug} href={`/areas/${a.slug}`} className="chip" style={{ padding: "8px 12px" }}>{a.name}</Link>)}
        </div>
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
          <div><b>محتاج ممرض النهارده؟</b><p>احكيلنا الحالة، وهنبعتلك السعر وأقرب ممرض مناسب.</p></div>
          <Link href={book()} className="btn btn-primary lp-big">اطلب ممرض</Link>
        </div>
      </section>

      <footer className="lp-foot">
        <div className="lp-wrap lp-foot-grid">
          <div><b>قريب</b><p className="small">رعاية تمريضية منزلية بممرضين مرخصين.</p></div>
          <div><b className="small">الخدمات</b>{shown.map((p) => <Link key={p.slug} href={`/services/${p.slug}`}>{p.title}</Link>)}</div>
          <div><b className="small">قريب</b><Link href="/book">اطلب ممرض</Link><Link href="/packages">الباقات</Link><Link href="/after-hospital">خارج من المستشفى</Link><Link href="/#areas">المناطق</Link><Link href="/join">اشتغل معانا</Link><Link href="/terms">الشروط</Link><Link href="/privacy">الخصوصية</Link><Link href="/login">دخول فريق قريب</Link></div>
        </div>
        <div className="lp-wrap small" style={{ marginTop: 14 }}>© قريب {new Date().getFullYear()}</div>
      </footer>

      <div className="lp-sticky"><Link href={book()} className="btn btn-primary lp-big">اطلب ممرض</Link></div>
      <ChatWidget />
    </div>
  );
}
