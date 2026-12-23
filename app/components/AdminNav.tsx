"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";

const icon = (d: string) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

const GROUPS: { title?: string; links: { href: string; label: string; icon: React.ReactNode }[] }[] = [
  { links: [{ href: "/admin", label: "الرئيسية", icon: icon("M3 12l9-8 9 8M5 10v10h5v-6h4v6h5V10") }] },
  { title: "التشغيل", links: [
    { href: "/admin/requests", label: "الطلبات", icon: icon("M9 4h6M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2M8 11h8M8 15h5") },
    { href: "/admin/roster", label: "الروستر", icon: icon("M3 4h18v18H3zM3 10h18M9 4v18M15 4v18") },
    { href: "/admin/live", label: "التتبع المباشر", icon: icon("M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z") },
    { href: "/admin/availability", label: "إتاحة الممرضين", icon: icon("M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 15l2 2 4-4") },
  ] },
  { title: "الفريق", links: [
    { href: "/admin/nurses", label: "الممرضين", icon: icon("M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M22 11h-6") },
    { href: "/admin/reviews", label: "التقييمات", icon: icon("M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z") },
    { href: "/admin/hiring", label: "التوظيف", icon: icon("M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM16 11l2 2 4-4") },
    { href: "/admin/partners", label: "الشركاء والعمولات", icon: icon("M3 21V8l9-5 9 5v13M9 21v-6h6v6M3 21h18") },
  ] },
  { title: "الفلوس", links: [
    { href: "/admin/finance", label: "المالية", icon: icon("M2 6h20v12H2zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 12h.01M18 12h.01") },
    { href: "/admin/pricing", label: "الأسعار والخدمات", icon: icon("M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6") },
    { href: "/admin/promos", label: "أكواد الخصم", icon: icon("M20 12l-8 8-9-9V3h8l9 9zM7.5 7.5h.01") },
  ] },
];
// Only the owner sees these
const OWNER_GROUP = { title: "المدير", links: [
  { href: "/admin/team", label: "فريق الإدارة", icon: icon("M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75") },
  { href: "/admin/activity", label: "سجل النشاط", icon: icon("M12 8v4l3 3M3 12a9 9 0 1 0 9-9 9 9 0 0 0-9 9z") },
] };

export default function AdminNav({ name, role, isOwner = false }: { name: string; role: string; isOwner?: boolean }) {
  const path = usePathname();
  const groups = isOwner ? [...GROUPS, OWNER_GROUP] : GROUPS;
  // every admin page opened goes to the owner's activity log
  useEffect(() => { supabaseBrowser().rpc("log_activity", { p_kind: "view", p_action: path }).then(() => {}); }, [path]);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); }, [path]);
  const current = groups.flatMap((g) => g.links).find((l) => (l.href === "/admin" ? path === "/admin" : path.startsWith(l.href)));

  async function logout() {
    await supabaseBrowser().auth.signOut();
    router.replace("/admin/login");
    router.refresh();
  }

  return (
    <aside className={"sidebar" + (open ? " open" : "")}>
      <div className="brand">
        <img src="/logo-mark.svg" alt="" />
        <div>
          <b>قريب</b>
          <span>لوحة الإدارة</span>
        </div>
      </div>
      <nav className="nav-groups">
        {groups.map((g, i) => (
          <div key={i} className="nav-group">
            {g.title && <div className="nav-title">{g.title}</div>}
            {g.links.map((l) => (
              <Link key={l.href} href={l.href} className={"nav-link" + ((l.href === "/admin" ? path === "/admin" : path.startsWith(l.href)) ? " active" : "")}>
                {l.icon}
                <span>{l.label}</span>
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <div className="sidebar-foot stack">
        <button className="btn btn-sm menu-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "✕" : "☰"} {current?.label || "القائمة"}
        </button>
        <div>
          {name}
          <div style={{ opacity: 0.75 }}>{role === "admin" ? "مدير" : "عمليات"}</div>
        </div>
        <button className="btn btn-sm" onClick={logout}>خروج</button>
      </div>
    </aside>
  );
}
