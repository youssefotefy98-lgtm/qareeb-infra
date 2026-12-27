import Link from "@/components/LangLink";
import ChatWidget from "@/components/customer/ChatWidget";
import ChatButton from "@/components/customer/ChatButton";
import LangSwitch from "@/components/LangSwitch";
import MobileMenu from "@/components/customer/MobileMenu";
import { AREAS } from "@/lib/areas";
import { SERVICE_PAGES } from "@/lib/services-content";
import { BRAND, LOGO, NURSE_URL } from "@/lib/site";
import { getT } from "@/lib/i18n-server";

const NAV = [
  { href: "/#services", t: "الخدمات" },
  { href: "/after-hospital", t: "بعد المستشفى" },
  { href: "/packages", t: "الباقات" },
  { href: "/standards", t: "مين بييجي بيتك" },
  { href: "/guides", t: "دليل العيلة" },
];

/** Header, footer, chat and the phone action bar around every public marketing page */
export default async function SiteShell({ children, bookHref = "/book", bookText, chatText, refCode, jsonLd }: {
  children: React.ReactNode; bookHref?: string; bookText?: string; chatText?: string; refCode?: string | null; jsonLd?: object[];
}) {
  const { t, all, lang } = await getT();
  const nav = all(NAV);
  // a partner's code follows the visitor to the home, packages and booking pages
  const keep = (href: string) => (refCode && ["/", "/packages"].includes(href) ? `${href}?ref=${encodeURIComponent(refCode)}` : href);
  return (
    <div className="lp st">
      {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(all(jsonLd)).replace(/</g, "\\u003c") }} />}
      <header className="st-head">
        <div className="lp-wrap st-nav">
          <Link href={keep("/")} className="st-brand"><img src={LOGO[lang].plain} alt={BRAND[lang]} /></Link>
          <nav className="st-links" aria-label={t("القايمة الرئيسية")}>{nav.map((n) => <Link key={n.href} href={keep(n.href)}>{n.t}</Link>)}</nav>
          <Link href={bookHref} className="btn btn-primary st-head-cta">{bookText ?? t("اطلب ممرض")}</Link>
          <LangSwitch />
          <MobileMenu links={[...nav.map((n) => ({ href: keep(n.href), t: n.t })), { href: "/join", t: t("اشتغل معانا") }]} />
        </div>
      </header>
      <main>{children}</main>
      <footer className="st-foot">
        <div className="lp-wrap st-foot-grid">
          <div>
            <img className="st-foot-brand" src={LOGO[lang].fullWhite} alt={BRAND[lang]} loading="lazy" />
            <p>{t("تمريض منزلي في القاهرة والجيزة.")}</p>
            <p className="small">{t("{brand} مش خدمة طوارئ. لو المريض في خطر كلم الإسعاف")}{" "}<a href="tel:123">123</a>{" "}{t("فوراً.")}</p>
          </div>
          <nav aria-label={t("الخدمات")}><b>{t("الخدمات")}</b>{all(SERVICE_PAGES).map((p) => <Link key={p.slug} href={`/services/${p.slug}`}>{p.title}</Link>)}</nav>
          <nav aria-label={t("المناطق")}><b>{t("المناطق")}</b>{all(AREAS.slice(0, 12)).map((a) => <Link key={a.slug} href={`/areas/${a.slug}`}>{a.name}</Link>)}<Link href="/#areas">{t("كل المناطق")}</Link></nav>
          <nav aria-label={t("روابط")}><b>{BRAND[lang]}</b><Link href="/book">{t("اطلب ممرض")}</Link><Link href="/packages">{t("الباقات")}</Link><Link href="/after-hospital">{t("بعد المستشفى")}</Link><Link href="/abroad">{t("أهلك في مصر")}</Link><Link href="/standards">{t("مين بييجي بيتك")}</Link><Link href="/guides">{t("دليل العيلة")}</Link><Link href="/join">{t("اشتغل معانا")}</Link><Link href="/terms">{t("الشروط")}</Link><Link href="/privacy">{t("الخصوصية")}</Link><a href={`${NURSE_URL}/nurse/login`}>{t("دخول الممرضين")}</a></nav>
        </div>
        <div className="lp-wrap small st-copy">© {BRAND[lang]} {new Date().getFullYear()}</div>
      </footer>
      <div className="st-bar"><Link href={bookHref} className="btn btn-primary">{bookText ?? t("اطلب ممرض أو مساعد")}</Link><ChatButton className="btn" text={chatText}>{t("احجز بالشات")}</ChatButton></div>
      <ChatWidget />
    </div>
  );
}

/** Questions and answers as native, crawlable disclosure rows */
export async function Faq({ list, open = 0 }: { list: { q: string; a: string }[]; open?: number }) {
  const { all } = await getT();
  return <div className="st-faq">{all(list).map((f, i) => <details key={f.q} open={i === open}><summary>{f.q}</summary><p>{f.a}</p></details>)}</div>;
}

export async function CtaBand({ title, text, bookHref = "/book", chatText }: { title: string; text: string; bookHref?: string; chatText?: string }) {
  const { t } = await getT();
  return (
    <section className="lp-wrap st-sec">
      <div className="st-cta">
        <div><h2>{title}</h2><p>{text}</p></div>
        <div className="st-cta-btns"><Link href={bookHref} className="btn st-light">{t("اطلب ممرض أو مساعد")}</Link><ChatButton className="btn st-line" text={chatText}>{t("احجز بالشات")}</ChatButton></div>
      </div>
    </section>
  );
}

export async function Crumbs({ items }: { items: { t: string; href?: string }[] }) {
  const { t, lang } = await getT();
  return <nav className="st-crumbs" aria-label={t("مكانك في الموقع")}><Link href="/">{BRAND[lang]}</Link>{items.map((x) => <span key={x.t}> / {x.href ? <Link href={x.href}>{x.t}</Link> : x.t}</span>)}</nav>;
}
