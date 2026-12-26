import Link from "@/components/LangLink";
import { notFound } from "next/navigation";
import SiteShell, { Crumbs, CtaBand, Faq } from "@/components/customer/SiteShell";
import { GUIDES, guideBySlug } from "@/lib/guides";
import { SERVICE_PAGES } from "@/lib/services-content";
import { OG_IMAGE, crumbsLd, faqLd, pageMeta, provider } from "@/lib/seo";
import { BRAND, SITE_URL } from "@/lib/site";
import { getT } from "@/lib/i18n-server";
import { localeOf, langHref } from "@/lib/i18n";

export const dynamicParams = false;
export const generateStaticParams = () => GUIDES.map((g) => ({ slug: g.slug }));
type P = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: P) {
  const g = guideBySlug((await params).slug);
  return g ? pageMeta({ title: g.seoTitle, description: g.summary, path: `/guides/${g.slug}`, type: "article" }) : {};
}

export default async function GuidePage({ params }: P) {
  const { t, all, lang } = await getT();
  const g = all(guideBySlug((await params).slug));
  if (!g) notFound();
  const path = `/guides/${g.slug}`;
  const ld = [
    { "@context": "https://schema.org", "@type": "Article", headline: g.title, description: g.summary, inLanguage: lang === "en" ? "en" : "ar-EG", mainEntityOfPage: SITE_URL + langHref(path, lang),
      image: SITE_URL + OG_IMAGE.url, datePublished: g.updated, dateModified: g.updated, author: provider, publisher: provider, ...(g.sources ? { citation: g.sources.map((s) => s.url) } : {}) },
    faqLd(g.faq), crumbsLd([{ name: t("دليل العيلة"), path: "/guides" }, { name: g.title, path }]),
  ];
  const services = all(SERVICE_PAGES).filter((p) => g.services.includes(p.slug));
  return (
    <SiteShell jsonLd={ld}>
      <article className="st-article">
        <Crumbs items={[{ t: t("دليل العيلة"), href: "/guides" }, { t: g.title }]} />
        <h1>{g.title}</h1>
        <p className="muted small">{t("فريق {brand} · آخر تحديث")}{" "}<time dateTime={g.updated}>{new Date(g.updated).toLocaleDateString(localeOf(lang), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</time></p>
        <p className="st-answer">{g.answer}</p>
        {g.sections.map((s) => <section key={s.h}><h2>{s.h}</h2>{s.p && <p>{s.p}</p>}{s.list && <ul>{s.list.map((x) => <li key={x}>{x}</li>)}</ul>}</section>)}
        <section><h2>{t("أسئلة بتتسأل")}</h2><Faq list={g.faq} /></section>
        {g.sources && <section><h2>{t("المصادر")}</h2><ul>{g.sources.map((s) => <li key={s.url}><a href={s.url} rel="noreferrer" target="_blank" dir="ltr">{s.t}</a></li>)}</ul></section>}
        {g.medical && <p className="st-note">{t("المعلومات دي عامة ومش بديل عن الطبيب المعالج. لو المريض في خطر كلم الإسعاف")}{" "}<a href="tel:123">123</a>{" "}{t("فوراً.")}</p>}
        <section><h2>{t("خدمات ليها علاقة")}</h2><div className="st-chips">{services.map((p) => <Link key={p.slug} href={`/services/${p.slug}`}>{p.title}</Link>)}</div></section>
      </article>
      <CtaBand title={t("عايز حد يراجع الحالة معاك؟")} text={t("احكيها في الشات، ونقولك الخدمة المناسبة وتحجز من نفس المكان.")} />
    </SiteShell>
  );
}
