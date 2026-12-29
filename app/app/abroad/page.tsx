import Link from "@/components/LangLink";
import SiteShell, { Crumbs, CtaBand, Faq } from "@/components/customer/SiteShell";
import ChatButton from "@/components/customer/ChatButton";
import Guarantee from "@/components/customer/Guarantee";
import Icon from "@/components/customer/Icon";
import { ABROAD_CARD_ANSWER, ABROAD_CARD_QUESTION, ABROAD_FAQ, ABROAD_PAY, ABROAD_PAY_CARD, ABROAD_PLANS, ABROAD_STEPS } from "@/lib/marketing";
import { publicCardOn } from "@/lib/public-data";
import { BRAND, SITE_URL } from "@/lib/site";
import { CITIES, crumbsLd, faqLd, pageMeta, provider } from "@/lib/seo";
import { getT } from "@/lib/i18n-server";

const PATH = "/abroad", BOOK = "/book?abroad=1";
const TITLE = "رعاية تمريضية لأهلك في مصر وإنت مسافر";
const ASK = "أنا مسافر برّه مصر وعايز رعاية لأهلي في البيت";

export const generateMetadata = () => pageMeta({ title: TITLE, path: PATH, description: "مسافر وأهلك في القاهرة أو الجيزة؟ احجز ممرض أو مساعد تمريض برقمك الدولي، وتابع الزيارة واقرا تقريرها ورسم الضغط والسكر من مكانك." });

export const dynamic = "force-dynamic";

export default async function Abroad() {
  const { t, all } = await getT();
  const card = await publicCardOn();
  const faq = card ? ABROAD_FAQ.map((x) => (x.q === ABROAD_CARD_QUESTION ? { ...x, a: ABROAD_CARD_ANSWER } : x)) : ABROAD_FAQ;
  const jsonLd = [
    { "@context": "https://schema.org", "@type": "Service", name: TITLE, url: SITE_URL + PATH, serviceType: "Home nursing for parents of Egyptians abroad", provider, areaServed: CITIES },
    faqLd(faq), crumbsLd([{ name: t("أهلك في مصر"), path: PATH }]),
  ];
  return (
    <SiteShell chatText={t(ASK)} jsonLd={jsonLd} bookHref={BOOK}>
      <div className="st-top"><div className="lp-wrap">
        <Crumbs items={[{ t: t("أهلك في مصر") }]} />
        <h1>{t("مسافر وأهلك في مصر؟ تابع رعايتهم من مكانك")}</h1>
        <p className="lp-lead">{t("احجز لهم ممرض أو مساعد تمريض برقمك اللي برّه، واعرف مين راح وإمتى وصل، واقرا تقرير كل زيارة أول ما تخلص.")}</p>
        <div className="lp-cta"><Link href={BOOK} className="btn btn-primary lp-big">{t("احجز لأهلك")}</Link><ChatButton className="btn lp-big" text={t(ASK)}>{t("اسأل في الشات")}</ChatButton></div>
      </div></div>
      <section className="lp-wrap st-sec"><h2>{t("إزاي بتبقى معاهم وإنت بعيد")}</h2>
        <ol className="st-std" style={{ marginTop: 26 }}>{all(ABROAD_STEPS).map((x) => <li key={x.t}><span className="st-ic"><Icon name={x.icon} /></span><div><h3>{x.t}</h3><p className="muted">{x.d}</p></div></li>)}</ol>
      </section>
      <section className="lp-wrap st-sec"><h2>{t("اختار اللي يناسب أهلك")}</h2>
        <div className="st-needs">{all(ABROAD_PLANS).map((x) => <Link key={x.t} href={`${BOOK}&package=${x.slug}`}><span className="st-ic"><Icon name={x.icon} /></span><span><b>{x.t}</b><small>{x.d}</small></span></Link>)}</div>
        <p className="muted small" style={{ marginTop: 14 }}>{t("محتاج زيارة واحدة بس، زي حقنة أو غيار جرح؟")}{" "}<Link href={BOOK}>{t("احجزها من هنا")}</Link>{t(". والسعر بيتحدد على حسب الحالة، وبيوصلك قبل أي دفع.")}</p>
      </section>
      <section className="lp-wrap st-sec"><h2>{t("هتدفع إزاي وإنت برّه")}</h2>
        <ul className="st-std" style={{ marginTop: 26 }}>{all(card ? ABROAD_PAY_CARD : ABROAD_PAY).map((x) => <li key={x.t}><span className="st-ic"><Icon name={x.icon} /></span><div><h3>{x.t}</h3><p className="muted">{x.d}</p></div></li>)}</ul>
        <p className="muted small" style={{ marginTop: 14 }}>{t("السعر النهائي وطريقة الدفع بيوصلوك أول ما تأكد بيانات المريض، فمش هتدفع حاجة قبل ما تعرف السعر.")}</p>
      </section>
      <section className="lp-wrap st-sec"><Guarantee /></section>
      <section className="lp-wrap st-sec st-split"><div><h2>{t("أسئلة المسافرين")}</h2></div><Faq list={faq} /></section>
      <CtaBand title={t("{brand} جنب أهلك وإنت بعيد")} text={t("احكيلنا الحالة، ومختص يراجعها ويرد عليك على واتساب.")} bookHref={BOOK} chatText={t(ASK)} />
    </SiteShell>
  );
}
