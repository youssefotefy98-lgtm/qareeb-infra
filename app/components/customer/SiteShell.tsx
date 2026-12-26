import Link from "next/link";
import ChatWidget from "@/components/customer/ChatWidget";
import ChatButton from "@/components/customer/ChatButton";
import MobileMenu from "@/components/customer/MobileMenu";
import { AREAS } from "@/lib/areas";
import { SERVICE_PAGES } from "@/lib/services-content";
import { BRAND, NURSE_URL } from "@/lib/site";

const NAV = [
  { href: "/#services", t: "الخدمات" },
  { href: "/after-hospital", t: "بعد المستشفى" },
  { href: "/packages", t: "الباقات" },
  { href: "/standards", t: "مين بييجي بيتك" },
  { href: "/guides", t: "دليل العيلة" },
];

/** Header, footer, chat and the phone action bar around every public marketing page */
export default function SiteShell({ children, bookHref = "/book", bookText = "اطلب ممرض", chatText, refCode, jsonLd }: {
  children: React.ReactNode; bookHref?: string; bookText?: string; chatText?: string; refCode?: string | null; jsonLd?: object[];
}) {
  // a partner's code follows the visitor to the home, packages and booking pages
  const keep = (href: string) => (refCode && ["/", "/packages"].includes(href) ? `${href}?ref=${encodeURIComponent(refCode)}` : href);
  return (
    <div className="lp st">
      {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />}
      <header className="st-head">
        <div className="lp-wrap st-nav">
          <Link href={keep("/")} className="st-brand"><img src="/logo.svg" alt={BRAND.ar} /></Link>
          <nav className="st-links" aria-label="القايمة الرئيسية">{NAV.map((n) => <Link key={n.href} href={keep(n.href)}>{n.t}</Link>)}</nav>
          <Link href={bookHref} className="btn btn-primary st-head-cta">{bookText}</Link>
          <MobileMenu links={[...NAV.map((n) => ({ href: keep(n.href), t: n.t })), { href: "/join", t: "اشتغل معانا" }]} />
        </div>
      </header>
      <main>{children}</main>
      <footer className="st-foot">
        <div className="lp-wrap st-foot-grid">
          <div>
            <img className="st-foot-brand" src="/logo-full-white.svg" alt={`${BRAND.ar}، ${BRAND.descriptor}`} loading="lazy" />
            <p>تمريض منزلي في القاهرة والجيزة.</p>
            <p className="small">{BRAND.ar} مش خدمة طوارئ. لو المريض في خطر كلم الإسعاف <a href="tel:123">123</a> فوراً.</p>
          </div>
          <nav aria-label="الخدمات"><b>الخدمات</b>{SERVICE_PAGES.map((p) => <Link key={p.slug} href={`/services/${p.slug}`}>{p.title}</Link>)}</nav>
          <nav aria-label="المناطق"><b>المناطق</b>{AREAS.slice(0, 12).map((a) => <Link key={a.slug} href={`/areas/${a.slug}`}>{a.name}</Link>)}<Link href="/#areas">كل المناطق</Link></nav>
          <nav aria-label="روابط"><b>{BRAND.ar}</b><Link href="/book">اطلب ممرض</Link><Link href="/packages">الباقات</Link><Link href="/after-hospital">بعد المستشفى</Link><Link href="/abroad">أهلك في مصر</Link><Link href="/standards">مين بييجي بيتك</Link><Link href="/guides">دليل العيلة</Link><Link href="/join">اشتغل معانا</Link><Link href="/terms">الشروط</Link><Link href="/privacy">الخصوصية</Link><a href={`${NURSE_URL}/nurse/login`}>دخول الممرضين</a></nav>
        </div>
        <div className="lp-wrap small st-copy">© {BRAND.ar} {new Date().getFullYear()}</div>
      </footer>
      <div className="st-bar"><Link href={bookHref} className="btn btn-primary">{bookText}</Link><ChatButton className="btn" text={chatText}>احجز بالشات</ChatButton></div>
      <ChatWidget />
    </div>
  );
}

/** Questions and answers as native, crawlable disclosure rows */
export function Faq({ list, open = 0 }: { list: { q: string; a: string }[]; open?: number }) {
  return <div className="st-faq">{list.map((f, i) => <details key={f.q} open={i === open}><summary>{f.q}</summary><p>{f.a}</p></details>)}</div>;
}

export function CtaBand({ title, text, bookHref = "/book", chatText }: { title: string; text: string; bookHref?: string; chatText?: string }) {
  return (
    <section className="lp-wrap st-sec">
      <div className="st-cta">
        <div><h2>{title}</h2><p>{text}</p></div>
        <div className="st-cta-btns"><Link href={bookHref} className="btn st-light">اطلب ممرض</Link><ChatButton className="btn st-line" text={chatText}>احجز بالشات</ChatButton></div>
      </div>
    </section>
  );
}

export function Crumbs({ items }: { items: { t: string; href?: string }[] }) {
  return <nav className="st-crumbs" aria-label="مكانك في الموقع"><Link href="/">{BRAND.ar}</Link>{items.map((x) => <span key={x.t}> / {x.href ? <Link href={x.href}>{x.t}</Link> : x.t}</span>)}</nav>;
}
