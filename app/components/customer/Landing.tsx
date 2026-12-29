import Link from "@/components/LangLink";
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
import { getT } from "@/lib/i18n-server";

// what families say, not what we call the service
const NEEDS: { icon: IconName; t: string; d: string; href: string }[] = [
  { icon: "home", t: "خارج من المستشفى", d: "نرتب الرعاية قبل ما توصلوا البيت", href: "/after-hospital" },
  { icon: "syringe", t: "عنده حقن أو محاليل", d: "ممرض ينفذ روشتة الطبيب", href: "/services/injections-iv" },
  { icon: "bandage", t: "عنده جرح أو قرحة فراش", d: "غيار معقّم ومتابعة للالتئام", href: "/services/wound-care" },
  { icon: "elder", t: "كبير سن محتاج حد جنبه", d: "مرافقة 12 أو 24 ساعة", href: "/services/elderly-care" },
  { icon: "monitor", t: "على أجهزة في البيت", d: "ممرض رعاية مركزة", href: "/services/icu-at-home" },
  { icon: "lungs", t: "محتاج جلسات بخار", d: "بالدوا اللي الطبيب كاتبه", href: "/services/nebulizer" },
];
const WHO: { icon: IconName; t: string; d: string; who: string }[] = [
  { icon: "syringe", t: "ممرض", d: "لو محتاج حقن أو محاليل، غيار جرح، قسطرة، أو متابعة أجهزة.", who: "nurse" },
  { icon: "hands", t: "مساعد تمريض", d: "لو محتاج مساعدة في الحمّام والأكل والحركة، أو حد يفضل مع كبير السن.", who: "aide" },
];
const GROUPS = [
  { t: "زيارات تمريض", d: "الممرض بييجي يعمل المطلوب ويمشي", slugs: ["injections-iv", "cannula", "wound-care", "urinary-catheter", "ryle-tube", "nebulizer"] },
  { t: "رعاية بالساعات", d: "حد يفضل مع المريض", slugs: ["patient-care-aide", "elderly-care", "nursing-shifts", "icu-at-home"] },
];
const STEPS = [
  { t: "احكيلنا الحالة", d: "من الموقع أو الشات. الخدمة، والعنوان، والميعاد، من غير تسجيل حساب." },
  { t: "اختار مين ييجي لك", d: "من المتاحين في ميعادك: الصورة والخبرة والتقييم. أو سيب الاختيار علينا." },
  { t: "يوصلك السعر النهائي", d: "بيتحسب من بيانات المريض اللي بتكتبها، وبيظهرلك أول ما تبعت الطلب. مفيش دفع قبل موافقتك." },
  { t: "تابع الزيارة", d: "تعرف مين جاي، وإمتى اتحرك ووصل، وبعدها يوصلك التقرير." },
];

// real numbers are shown only once they say something (a launch-week "12 visits" hurts more than it helps)
const SHOW_STATS_FROM = 100;
const SHOW_REVIEWS_FROM = 3;

export default async function Landing({ services, whatsapp, refCode, packages = [], reviews = [], stats = null }: {
  services: PublicService[]; whatsapp: string | null; refCode?: string | null; packages?: PublicPkg[]; reviews?: Review[]; stats?: Stats | null;
}) {
  const { t, all } = await getT();
  const ref = refCode ? `?ref=${encodeURIComponent(refCode)}` : "";
  const book = `/book${ref}`;
  const live = SERVICE_PAGES.filter((p) => services.some((s) => p.match(s.name_ar)));
  const shown = all(live.length ? live : SERVICE_PAGES);
  const showStats = !!stats && stats.visits >= SHOW_STATS_FROM;
  const waHref = waLink(whatsapp, t("السلام عليكم، عايز أستفسر عن خدمة تمريض في البيت"));
  const faq = GENERAL_FAQ.filter((f) => f.q !== "الممرضين مرخصين؟");
  const best = packages.length ? Math.max(...packages.map((p) => p.discount)) : 0;

  return (
    <SiteShell bookHref={book} refCode={refCode}
      jsonLd={[orgLd(whatsapp, shown.map((p) => ({ name: p.title, url: `${SITE_URL}/services/${p.slug}` }))), siteLd, faqLd([...WORRIES, ...faq])]}>
      <div className="st-hero">
        <div className="lp-wrap st-hero-grid">
          <div>
            <p className="st-where"><Icon name="pin" size={18} />{" "}{t("القاهرة والجيزة")}</p>
            <h1>{t("تمريض منزلي تطمّن له، وتتابعه خطوة بخطوة")}</h1>
            <p className="lp-lead">{t("شوف مين متاح في ميعادك واختار بنفسك مين ييجي البيت، ممرض مرخّص أو مساعد تمريض. تعرف السعر قبل ما تدفع، ويوصلك تقرير بعد كل زيارة.")}</p>
            <div className="lp-cta">
              <Link href={book} className="btn btn-primary lp-big">{t("اطلب ممرض أو مساعد")}</Link>
              <ChatButton className="btn lp-big" >{t("احجز بالشات")}</ChatButton>
            </div>
            {waHref && <p className="st-wa">{t("أو")}{" "}<a href={waHref} target="_blank" rel="noreferrer">{t("كلمنا على واتساب")}</a></p>}
          </div>
          <PhoneDemo />
        </div>
      </div>

      <section className="lp-wrap st-lift" aria-labelledby="needs"><div>
        <h2 id="needs">{t("المريض محتاج إيه؟")}</h2>
        <div className="st-needs">{all(NEEDS).map((n) => <Link key={n.t} href={n.href}><span className="st-ic"><Icon name={n.icon} /></span><span><b>{n.t}</b><small>{n.d}</small></span></Link>)}</div>
        <InstallApp name={t("{brand}")} why={t("تطلب ممرض وتتابع زيارتك بلمسة من شاشة موبايلك.")} />
      </div></section>

      <section className="st-band"><div className="lp-wrap">
        <h2>{t("اطلب ممرض أو مساعد تمريض، على حسب حالة المريض")}</h2>
        <div className="st-who">{all(WHO).map((w) => <Link key={w.who} href={`/book?who=${w.who}${refCode ? `&ref=${encodeURIComponent(refCode)}` : ""}`}><span className="st-ic"><Icon name={w.icon} /></span><span><b>{w.t}</b><small>{w.d}</small></span></Link>)}</div>
        <p className="st-who-help">{t("مش متأكد؟")}{" "}<Link href="/guides/nurse-or-aide"><b>{t("اعرف مين مناسب للحالة")}</b></Link></p>
        <h2>{t("العيلة عارفة كل حاجة، حتى لو مش في البيت")}</h2>
        <div className="st-why">{all(ADVANTAGES).map((x) => <div key={x.t}><span className="st-ic"><Icon name={x.icon} /></span><h3>{x.t}</h3><p>{x.d}</p></div>)}</div>
        <p style={{ marginTop: 22 }}>{t("مسافر وأهلك في مصر؟")}{" "}<Link href="/abroad"><b>{t("احجز لهم وتابع من مكانك")}</b></Link></p>
        {showStats && (
          <div className="lp-stats">
            <div><b>{stats!.visits.toLocaleString("en-US")}</b><span>{t("زيارة خلصت")}</span></div>
            {stats!.ratings >= 10 && stats!.rating && <div><b>{stats!.rating} ★</b><span>{t("متوسط تقييم العملاء")}</span></div>}
            <div><b>{stats!.nurses}</b><span>{t("ممرض ومساعد متراجعين")}</span></div>
          </div>
        )}
      </div></section>

      <section className="lp-wrap st-sec" id="services">
        <h2>{t("خدمات التمريض المنزلي")}</h2>
        <div className="st-svc">
          {all(GROUPS).map((g) => (
            <div key={g.t}><h3>{g.t}</h3><p className="muted">{g.d}</p>
              <ul>{shown.filter((p) => g.slugs.includes(p.slug)).map((p) => <li key={p.slug}><Link href={`/services/${p.slug}`}><Icon name={SERVICE_ICON[p.slug] ?? "hands"} /><span>{p.title}</span></Link></li>)}</ul>
            </div>
          ))}
        </div>
      </section>

      <section className="lp-wrap st-sec" id="after-hospital">
        <div className="st-dis">
          <div><h2>{t("المريض خارج من المستشفى؟")}</h2><p>{t("ابعت تقرير الخروج، ونرتب الممرض المناسب لخطة الطبيب قبل ما توصلوا البيت.")}</p><Link href="/after-hospital" className="btn st-light">{t("شوف بنرتبها إزاي")}</Link></div>
          <ol>{all(DISCHARGE.slice(0, 3)).map((x) => <li key={x.t}><b>{x.t}</b><p>{x.d}</p></li>)}</ol>
        </div>
      </section>

      <section className="lp-wrap st-sec">
        <h2>{t("من الطلب لحد باب البيت")}</h2>
        <ol className="st-steps">{all(STEPS).map((x, i) => <li key={x.t}><span>{i + 1}</span><h3>{x.t}</h3><p>{x.d}</p></li>)}</ol>
      </section>

      {packages.length > 0 && (
        <section className="lp-wrap st-sec" id="packages">
          <h2>{t("محتاج رعاية كذا يوم؟ وفّر لحد {best}", { best: pct(best) })}</h2>
          <div className="st-pk">
            {all(PKG_GROUPS).filter((g) => packages.some((p) => p.grp === g.key)).map((g) => (
              <Link key={g.key} href={`/packages${ref}#${g.key}`}><b>{g.title}</b><p>{g.sub}</p><span>{t("خصم لحد {x}", { x: pct(Math.max(...packages.filter((p) => p.grp === g.key).map((p) => p.discount))) })}</span></Link>
            ))}
          </div>
        </section>
      )}

      <section className="lp-wrap st-sec st-split">
        <div><h2>{t("قبل ما تدخّل حد غريب بيتك")}</h2><p className="muted">{t("الأسئلة اللي في بال كل عيلة.")}</p><Link href="/standards" className="btn">{t("إزاي بنختار الممرضين")}</Link></div>
        <Faq list={WORRIES} />
      </section>

      <section className="lp-wrap st-sec"><Guarantee /></section>

      {reviews.length >= SHOW_REVIEWS_FROM && (
        <section className="lp-wrap st-sec" id="reviews">
          <h2>{t("قالوا عن {brand}")}</h2>
          <p className="muted">{t("تقييمات من عملاء بعد زياراتهم.")}</p>
          <div className="lp-reviews">
            {reviews.map((r, i) => (
              <figure key={i} className="lp-review">
                <div className="lp-stars" aria-label={t("{stars} من 5", { stars: r.stars })}>{"★".repeat(r.stars)}<span>{"★".repeat(5 - r.stars)}</span></div>
                <blockquote>{r.comment}</blockquote>
                <figcaption>{r.name}{r.area ? ` · ${t(r.area)}` : ""} · <span className="muted">{t(r.service)}</span></figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      <section className="lp-wrap st-sec">
        <div className="row-between"><h2>{t("دليل العيلة")}</h2><Link href="/guides">{t("كل المقالات")}</Link></div>
        <div className="st-guides">{all(GUIDES.slice(0, 3)).map((g) => <Link key={g.slug} href={`/guides/${g.slug}`}><h3>{g.title}</h3><p>{g.summary}</p></Link>)}</div>
      </section>

      <section className="lp-wrap st-sec" id="areas">
        <h2>{t("بنيجي لحد عندك في القاهرة والجيزة")}</h2>
        <div className="st-chips">{all(AREAS).map((a) => <Link key={a.slug} href={`/areas/${a.slug}`}>{a.name}</Link>)}</div>
      </section>

      <section className="lp-wrap st-sec st-split"><div><h2>{t("أسئلة بتتسأل كتير")}</h2></div><Faq list={faq} open={-1} /></section>

      <CtaBand title={t("احكيلنا الحالة دلوقتي")} text={t("احجز من الموقع أو بالشات في دقيقتين، وتعرف السعر النهائي قبل أي دفع.")} bookHref={book} />
    </SiteShell>
  );
}
