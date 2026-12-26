import { guideBySlug } from "@/lib/guides";
import Link from "@/components/LangLink";
import SiteShell, { Crumbs, CtaBand, Faq } from "@/components/customer/SiteShell";
import ChatButton from "@/components/customer/ChatButton";
import Icon, { SERVICE_ICON } from "@/components/customer/Icon";
import { DISCHARGE, DISCHARGE_CASES, DISCHARGE_PREPARE, WORRIES } from "@/lib/marketing";
import { SERVICE_PAGES } from "@/lib/services-content";
import { BRAND, SITE_URL } from "@/lib/site";
import { CITIES, crumbsLd, faqLd, pageMeta, provider } from "@/lib/seo";
import { getT } from "@/lib/i18n-server";

const PATH = "/after-hospital";
const TITLE = "رعاية تمريضية في البيت بعد الخروج من المستشفى";
const ASK = "المريض خارج من المستشفى وعايز ممرض في البيت";

export const generateMetadata = () => pageMeta({ title: TITLE, path: PATH, description: "خارج من المستشفى؟ ابعت تقرير الخروج ونرتب ممرض أو مساعد تمريض أو رعاية مركزة في البيت بخطة الطبيب من أول يوم. القاهرة والجيزة." });

// the services a family usually needs after a hospital stay
const FIT = ["injections-iv", "wound-care", "urinary-catheter", "nursing-shifts", "icu-at-home", "patient-care-aide"];

export default async function AfterHospital() {
  const { t, all } = await getT();
  const faq = WORRIES.slice(0, 4);
  const jsonLd = [
    { "@context": "https://schema.org", "@type": "Service", name: TITLE, url: SITE_URL + PATH, serviceType: "Home nursing after hospital discharge", provider, areaServed: CITIES },
    faqLd(faq), crumbsLd([{ name: t("بعد المستشفى"), path: PATH }]),
  ];
  return (
    <SiteShell chatText={t(ASK)} jsonLd={jsonLd}>
      <div className="st-top"><div className="lp-wrap">
        <Crumbs items={[{ t: t("بعد المستشفى") }]} />
        <h1>{t("خارج من المستشفى؟ الرعاية تكمل في البيت")}</h1>
        <p className="lp-lead">{t("ابعت تقرير الخروج، ومختص من {brand} يراجعه ويرتب الممرض المناسب لخطة الطبيب قبل ما توصلوا البيت.")}</p>
        <div className="lp-cta"><ChatButton className="btn btn-primary lp-big" text={t(ASK)}>{t("ابعت الحالة في الشات")}</ChatButton><Link href="/book" className="btn lp-big">{t("اطلب ممرض")}</Link></div>
      </div></div>
      <section className="lp-wrap st-sec"><h2>{t("من المستشفى للبيت، خطوة بخطوة")}</h2>
        <ol className="st-std" style={{ marginTop: 26 }}>{all(DISCHARGE).map((x, i) => <li key={x.t}><span className="st-ic"><b>{i + 1}</b></span><div><h3>{x.t}</h3><p className="muted">{x.d}</p></div></li>)}</ol>
      </section>
      <section className="lp-wrap st-sec st-cols">
        <div><h2>{t("لو المريض")}</h2><ul className="st-list">{all(DISCHARGE_CASES).map((x) => <li key={x}>{x}</li>)}</ul></div>
        <div><h2>{t("جهّز قبل الخروج")}</h2><ul className="st-list">{all(DISCHARGE_PREPARE).map((x) => <li key={x}>{x}</li>)}</ul>{guideBySlug("hospital-discharge-checklist") && <p style={{ marginTop: 14 }}><Link href="/guides/hospital-discharge-checklist">{t("القايمة الكاملة لتجهيز البيت")}</Link></p>}</div>
      </section>
      <section className="lp-wrap st-sec"><h2>{t("خدمات ممكن المريض يحتاجها")}</h2>
        <div className="st-needs">{all(SERVICE_PAGES).filter((p) => FIT.includes(p.slug)).map((p) => <Link key={p.slug} href={`/services/${p.slug}`}><span className="st-ic"><Icon name={SERVICE_ICON[p.slug] ?? "hands"} /></span><b>{p.title}</b></Link>)}</div>
        <p className="muted small" style={{ marginTop: 14 }}>{t("الأجهزة والأدوية والمستلزمات بتكون عند المريض بروشتة الطبيب، والممرض بيتعامل معاها ويتابعها.")}</p>
      </section>
      <section className="lp-wrap st-sec st-split"><div><h2>{t("أسئلة العيلة")}</h2></div><Faq list={faq} /></section>
      <CtaBand title={t("عرفت ميعاد الخروج؟")} text={t("ابعت التقرير دلوقتي عشان نرتب قبل ما توصلوا.")} chatText={t(ASK)} />
    </SiteShell>
  );
}
