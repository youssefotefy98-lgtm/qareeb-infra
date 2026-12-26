import Link from "next/link";
import SiteShell, { CtaBand, Faq } from "@/components/customer/SiteShell";
import ChatButton from "@/components/customer/ChatButton";
import Guarantee from "@/components/customer/Guarantee";
import PhoneDemo from "@/components/customer/PhoneDemo";
import Icon, { SERVICE_ICON, type IconName } from "@/components/customer/Icon";
import { PKG_GROUPS, pct } from "@/lib/packages";
import { waLink } from "@/lib/format";
import { GENERAL_FAQ, SERVICE_PAGES } from "@/lib/services-content";
import type { PublicPkg, PublicService, Review, Stats } from "@/lib/public-data";
import { ADVANTAGES, DISCHARGE, WORRIES } from "@/lib/marketing";
import InstallApp from "@/components/InstallApp";
import { GUIDES } from "@/lib/guides";
import { AREAS } from "@/lib/areas";
import { BRAND, SITE_URL } from "@/lib/site";
import { faqLd, orgLd, siteLd } from "@/lib/seo";

// what families say, not what we call the service
const NEEDS: { icon: IconName; t: string; d: string; href: string }[] = [
  { icon: "home", t: "خارج من المستشفى", d: "نرتب الرعاية قبل ما توصلوا البيت", href: "/after-hospital" },
  { icon: "syringe", t: "عنده حقن أو محاليل", d: "ممرض ينفذ روشتة الطبيب", href: "/services/injections-iv" },
  { icon: "bandage", t: "عنده جرح أو قرحة فراش", d: "غيار معقّم ومتابعة للالتئام", href: "/services/wound-care" },
  { icon: "elder", t: "كبير سن محتاج حد جنبه", d: "مرافقة 12 أو 24 ساعة", href: "/services/elderly-care" },
  { icon: "monitor", t: "على أجهزة في البيت", d: "ممرض رعاية مركزة", href: "/services/icu-at-home" },
  { icon: "lungs", t: "محتاج جلسات بخار", d: "بالدوا اللي الطبيب كاتبه", href: "/services/nebulizer" },
];
const GROUPS = [
  { t: "زيارات تمريض", d: "الممرض بييجي يعمل المطلوب ويمشي", slugs: ["injections-iv", "cannula", "wound-care", "urinary-catheter", "ryle-tube", "nebulizer"] },
  { t: "رعاية بالساعات", d: "حد يفضل مع المريض", slugs: ["patient-care-aide", "elderly-care", "nursing-shifts", "icu-at-home"] },
];
const STEPS = [
  { t: "احكيلنا الحالة", d: "من الموقع أو الشات. الخدمة، والعنوان، والميعاد، من غير تسجيل حساب." },
  { t: "اختار مين ييجي لك", d: "من المتاحين في ميعادك: الصورة والخبرة والتقييم. أو سيب الاختيار علينا." },
  { t: "يوصلك السعر النهائي", d: "مختص بيراجع الحالة ويبعتلك السعر على واتساب. مفيش دفع قبل موافقتك." },
  { t: "تابع الزيارة", d: "تعرف مين جاي، وإمتى اتحرك ووصل، وبعدها يوصلك التقرير." },
];

// real numbers are shown only once they say something (a launch-week "12 visits" hurts more than it helps)
const SHOW_STATS_FROM = 100;
const SHOW_REVIEWS_FROM = 3;

export default function Landing({ services, whatsapp, refCode, packages = [], reviews = [], stats = null }: {
  services: PublicService[]; whatsapp: string | null; refCode?: string | null; packages?: PublicPkg[]; reviews?: Review[]; stats?: Stats | null;
}) {
  const ref = refCode ? `?ref=${encodeURIComponent(refCode)}` : "";
  const book = `/book${ref}`;
  const live = SERVICE_PAGES.filter((p) => services.some((s) => p.match(s.name_ar)));
  const shown = live.length ? live : SERVICE_PAGES;
  const showStats = !!stats && stats.visits >= SHOW_STATS_FROM;
  const waHref = waLink(whatsapp, "السلام عليكم، عايز أستفسر عن خدمة تمريض في البيت");
  const faq = GENERAL_FAQ.filter((f) => f.q !== "الممرضين مرخصين؟");
  const best = packages.length ? Math.max(...packages.map((p) => p.discount)) : 0;

  return (
    <SiteShell bookHref={book} refCode={refCode}
      jsonLd={[orgLd(whatsapp, shown.map((p) => ({ name: p.title, url: `${SITE_URL}/services/${p.slug}` }))), siteLd, faqLd([...WORRIES, ...faq])]}>
      <div className="st-hero">
        <div className="lp-wrap st-hero-grid">
          <div>
            <p className="st-where"><Icon name="pin" size={18} /> القاهرة والجيزة</p>
            <h1>تمريض منزلي تطمّن له، وتتابعه خطوة بخطوة</h1>
            <p className="lp-lead">شوف مين متاح في ميعادك واختار بنفسك مين ييجي البيت، ممرض مرخّص أو مساعد تمريض. تعرف السعر قبل ما تدفع، ويوصلك تقرير بعد كل زيارة.</p>
            <div className="lp-cta">
              <Link href={book} className="btn btn-primary lp-big">اطلب ممرض</Link>
              <ChatButton className="btn lp-big" >احجز بالشات</ChatButton>
            </div>
            {waHref && <p className="st-wa">أو <a href={waHref} target="_blank" rel="noreferrer">كلمنا على واتساب</a></p>}
          </div>
          <PhoneDemo />
        </div>
      </div>

      <section className="lp-wrap st-lift" aria-labelledby="needs"><div>
        <h2 id="needs">المريض محتاج إيه؟</h2>
        <div className="st-needs">{NEEDS.map((n) => <Link key={n.t} href={n.href}><span className="st-ic"><Icon name={n.icon} /></span><span><b>{n.t}</b><small>{n.d}</small></span></Link>)}</div>
        <InstallApp name={BRAND.ar} why="تطلب ممرض وتتابع زيارتك بلمسة من شاشة موبايلك." />
      </div></section>

      <section className="st-band"><div className="lp-wrap">
        <h2>العيلة عارفة كل حاجة، حتى لو مش في البيت</h2>
        <div className="st-why">{ADVANTAGES.map((x) => <div key={x.t}><span className="st-ic"><Icon name={x.icon} /></span><h3>{x.t}</h3><p>{x.d}</p></div>)}</div>
        <p style={{ marginTop: 22 }}>مسافر وأهلك في مصر؟ <Link href="/abroad"><b>احجز لهم وتابع من مكانك</b></Link></p>
        {showStats && (
          <div className="lp-stats">
            <div><b>{stats!.visits.toLocaleString("en-US")}</b><span>زيارة خلصت</span></div>
            {stats!.ratings >= 10 && stats!.rating && <div><b>{stats!.rating} ★</b><span>متوسط تقييم العملاء</span></div>}
            <div><b>{stats!.nurses}</b><span>ممرض ومساعد متراجعين</span></div>
          </div>
        )}
      </div></section>

      <section className="lp-wrap st-sec" id="services">
        <h2>خدمات التمريض المنزلي</h2>
        <div className="st-svc">
          {GROUPS.map((g) => (
            <div key={g.t}><h3>{g.t}</h3><p className="muted">{g.d}</p>
              <ul>{shown.filter((p) => g.slugs.includes(p.slug)).map((p) => <li key={p.slug}><Link href={`/services/${p.slug}`}><Icon name={SERVICE_ICON[p.slug] ?? "hands"} /><span>{p.title}</span></Link></li>)}</ul>
            </div>
          ))}
        </div>
      </section>

      <section className="lp-wrap st-sec" id="after-hospital">
        <div className="st-dis">
          <div><h2>المريض خارج من المستشفى؟</h2><p>ابعت تقرير الخروج، ونرتب الممرض المناسب لخطة الطبيب قبل ما توصلوا البيت.</p><Link href="/after-hospital" className="btn st-light">شوف بنرتبها إزاي</Link></div>
          <ol>{DISCHARGE.slice(0, 3).map((x) => <li key={x.t}><b>{x.t}</b><p>{x.d}</p></li>)}</ol>
        </div>
      </section>

      <section className="lp-wrap st-sec">
        <h2>من الطلب لحد باب البيت</h2>
        <ol className="st-steps">{STEPS.map((x, i) => <li key={x.t}><span>{i + 1}</span><h3>{x.t}</h3><p>{x.d}</p></li>)}</ol>
      </section>

      {packages.length > 0 && (
        <section className="lp-wrap st-sec" id="packages">
          <h2>محتاج رعاية كذا يوم؟ وفّر لحد {pct(best)}</h2>
          <div className="st-pk">
            {PKG_GROUPS.filter((g) => packages.some((p) => p.grp === g.key)).map((g) => (
              <Link key={g.key} href={`/packages${ref}#${g.key}`}><b>{g.title}</b><p>{g.sub}</p><span>خصم لحد {pct(Math.max(...packages.filter((p) => p.grp === g.key).map((p) => p.discount)))}</span></Link>
            ))}
          </div>
        </section>
      )}

      <section className="lp-wrap st-sec st-split">
        <div><h2>قبل ما تدخّل حد غريب بيتك</h2><p className="muted">الأسئلة اللي في بال كل عيلة.</p><Link href="/standards" className="btn">إزاي بنختار الممرضين</Link></div>
        <Faq list={WORRIES} />
      </section>

      <section className="lp-wrap st-sec"><Guarantee /></section>

      {reviews.length >= SHOW_REVIEWS_FROM && (
        <section className="lp-wrap st-sec" id="reviews">
          <h2>قالوا عن {BRAND.ar}</h2>
          <p className="muted">تقييمات من عملاء بعد زياراتهم.</p>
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

      <section className="lp-wrap st-sec">
        <div className="row-between"><h2>دليل العيلة</h2><Link href="/guides">كل المقالات</Link></div>
        <div className="st-guides">{GUIDES.slice(0, 3).map((g) => <Link key={g.slug} href={`/guides/${g.slug}`}><h3>{g.title}</h3><p>{g.summary}</p></Link>)}</div>
      </section>

      <section className="lp-wrap st-sec" id="areas">
        <h2>بنيجي لحد عندك في القاهرة والجيزة</h2>
        <div className="st-chips">{AREAS.map((a) => <Link key={a.slug} href={`/areas/${a.slug}`}>{a.name}</Link>)}</div>
      </section>

      <section className="lp-wrap st-sec st-split"><div><h2>أسئلة بتتسأل كتير</h2></div><Faq list={faq} open={-1} /></section>

      <CtaBand title="احكيلنا الحالة دلوقتي" text="احجز من الموقع أو بالشات في دقيقتين، ومختص بيراجع الحالة قبل أي دفع." bookHref={book} />
    </SiteShell>
  );
}
