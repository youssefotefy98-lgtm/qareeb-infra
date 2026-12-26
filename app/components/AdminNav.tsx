"use client";

import Link from "@/components/LangLink";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import Icon, { type IconName } from "@/components/admin/icons";
import SearchBox from "@/components/admin/SearchBox";
import { QueueProvider, useQueue } from "@/components/admin/QueueContext";
import { useT } from "@/components/I18n";
import LangSwitch from "@/components/LangSwitch";
import { LOGO } from "@/lib/site";

type NavLink = { href: string; label: string; icon: IconName };
const GROUPS: { title?: string; links: NavLink[] }[] = [
  { links: [{ href: "/admin", label: "الرئيسية", icon: "home" }] },
  { title: "التشغيل", links: [
    { href: "/admin/requests", label: "الطلبات", icon: "requests" },
    { href: "/admin/live", label: "التتبع المباشر", icon: "live" },
    { href: "/admin/roster", label: "الروستر", icon: "roster" },
    { href: "/admin/availability", label: "إتاحة الممرضين", icon: "availability" },
    { href: "/admin/supplies", label: "المستلزمات", icon: "supplies" },
  ] },
  { title: "الناس", links: [
    { href: "/admin/customers", label: "العملاء", icon: "customers" },
    { href: "/admin/nurses", label: "الممرضين", icon: "nurses" },
    { href: "/admin/hiring", label: "التوظيف", icon: "hiring" },
    { href: "/admin/team-care", label: "متابعة الفريق", icon: "care" },
    { href: "/admin/partners", label: "الشركاء والعمولات", icon: "partners" },
    { href: "/admin/reviews", label: "التقييمات", icon: "reviews" },
    { href: "/admin/marketing", label: "التسويق", icon: "marketing" },
  ] },
  { title: "الفلوس", links: [
    { href: "/admin/finance", label: "المالية", icon: "finance" },
    { href: "/admin/reports", label: "التقارير", icon: "reports" },
    { href: "/admin/pricing", label: "الأسعار والخدمات", icon: "pricing" },
    { href: "/admin/promos", label: "أكواد الخصم", icon: "promos" },
  ] },
];
// Only the owner sees these
const OWNER_GROUP: { title: string; links: NavLink[] } = { title: "المدير", links: [
  { href: "/admin/team", label: "فريق الإدارة", icon: "team" },
  { href: "/admin/activity", label: "سجل النشاط", icon: "activity" },
] };
// what a phone shows along the bottom; everything else is one tap away under "المزيد"
const TABS: NavLink[] = [
  { href: "/admin", label: "الرئيسية", icon: "home" },
  { href: "/admin/requests", label: "الطلبات", icon: "requests" },
  { href: "/admin/live", label: "المباشر", icon: "live" },
  { href: "/admin/customers", label: "العملاء", icon: "customers" },
];

export default function AdminShell(props: { name: string; role: string; isOwner?: boolean; children: React.ReactNode }) {
  return <QueueProvider><Shell {...props} /></QueueProvider>;
}

function Shell({ name, role, isOwner = false, children }: { name: string; role: string; isOwner?: boolean; children: React.ReactNode }) {
  const { t: say, all, lang } = useT();
  const path = usePathname();
  const router = useRouter();
  const { queue } = useQueue();
  const [more, setMore] = useState(false);
  const [search, setSearch] = useState(false);
  const groups = all(isOwner ? [...GROUPS, OWNER_GROUP] : GROUPS);
  const active = (href: string) => (href === "/admin" ? path === "/admin" : path.startsWith(href));
  const current = groups.flatMap((g) => g.links).find((l) => active(l.href));

  // every admin page opened goes to the owner's activity log
  useEffect(() => { supabaseBrowser().rpc("log_activity", { p_kind: "view", p_action: path }).then(() => {}); setMore(false); }, [path]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.code === "KeyK") { e.preventDefault(); setSearch(true); } };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const items = queue?.items || [];
  const docs = items.filter((i) => i.kind === "docs").length;
  const hiring = items.filter((i) => i.kind.startsWith("interview")).length;
  // people waiting on management; "sometime today" items don't raise the counter
  const waiting = items.filter((i) => i.level > 1).length;
  const badge: Record<string, number> = {
    "/admin": waiting,
    "/admin/requests": new Set(items.filter((i) => i.request_id && i.level > 1 && i.kind !== "complaint").map((i) => i.request_id)).size,
    "/admin/supplies": items.filter((i) => i.kind.startsWith("supply_")).length,
    "/admin/nurses": docs, "/admin/hiring": hiring,
    "/admin/customers": items.filter((i) => i.kind === "complaint").length,
  };

  async function logout() {
    await supabaseBrowser().auth.signOut();
    router.replace("/admin/login");
    router.refresh();
  }

  const nav = groups.map((g, i) => (
    <div key={i} className="a-nav-group">
      {g.title && <div className="a-nav-title">{g.title}</div>}
      {g.links.map((l) => (
        <Link key={l.href} href={l.href} className={"a-nav-link" + (active(l.href) ? " active" : "")} aria-current={active(l.href) ? "page" : undefined}>
          <Icon name={l.icon} /><span>{l.label}</span>{badge[l.href] > 0 && <b className="a-badge">{badge[l.href]}</b>}
        </Link>
      ))}
    </div>
  ));
  const user = (
    <div className="a-user">
      <div><b>{name}</b><span>{isOwner ? say("المدير") : role === "admin" ? say("إدارة") : say("عمليات")}</span></div>
      <LangSwitch className="lang-switch on-dark" />
      <button className="a-icon-btn" onClick={logout} aria-label={say("خروج")} title={say("خروج")}><Icon name="logout" /></button>
    </div>
  );

  return (
    <div className="a-shell">
      <aside className="a-side">
        <Link href="/admin" className="a-brand"><img src={LOGO[lang].white} alt={say("{brand}")} /><span>{say("الإدارة")}</span></Link>
        <button className="a-side-search" onClick={() => setSearch(true)}><Icon name="search" size={16} /><span>{say("دوّر على طلب أو عميل")}</span><kbd>Ctrl K</kbd></button>
        <nav className="a-nav" aria-label={say("القايمة")}>{nav}</nav>
        {user}
      </aside>
      <header className="a-top">
        <img src="/logo-mark.svg" alt="" /><b>{current?.label || say("الإدارة")}</b>
        <button className="a-icon-btn" onClick={() => setSearch(true)} aria-label={say("بحث")}><Icon name="search" size={20} /></button>
      </header>
      <main className="a-main">{children}</main>
      <nav className="a-tabs" aria-label={say("القايمة السريعة")}>
        {all(TABS).map((l) => (
          <Link key={l.href} href={l.href} className={active(l.href) && !more ? "active" : ""}>
            <span className="a-tab-ic"><Icon name={l.icon} size={21} />{badge[l.href] > 0 && <b className="a-badge">{badge[l.href]}</b>}</span>{l.label}
          </Link>
        ))}
        <button className={more || (current && !TABS.some((t) => active(t.href))) ? "active" : ""} aria-expanded={more} onClick={() => setMore(!more)}>
          <span className="a-tab-ic"><Icon name={more ? "close" : "more"} size={21} />{docs + hiring > 0 && !more && <b className="a-badge">{docs + hiring}</b>}</span>{say("المزيد")}
        </button>
      </nav>
      {more && <div className="a-more" onClick={() => setMore(false)}><div onClick={(e) => e.stopPropagation()}>{nav}{user}</div></div>}
      {search && <SearchBox onClose={() => setSearch(false)} />}
    </div>
  );
}
