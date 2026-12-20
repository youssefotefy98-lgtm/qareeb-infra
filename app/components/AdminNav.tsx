"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";

const icon = (d: string) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

const LINKS = [
  { href: "/admin/requests", label: "الطلبات", icon: icon("M9 4h6M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2M8 11h8M8 15h5") },
  { href: "/admin/nurses", label: "الممرضين", icon: icon("M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M22 11h-6") },
  { href: "/admin/partners", label: "الشركاء والعمولات", icon: icon("M3 21V8l9-5 9 5v13M9 21v-6h6v6M3 21h18") },
  { href: "/admin/promos", label: "أكواد الخصم", icon: icon("M20 12l-8 8-9-9V3h8l9 9zM7.5 7.5h.01") },
];

export default function AdminNav({ name, role }: { name: string; role: string }) {
  const path = usePathname();
  const router = useRouter();

  async function logout() {
    await supabaseBrowser().auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <aside className="sidebar">
      <div className="brand">
        <img src="/logo-mark.svg" alt="" />
        <div>
          <b>قريب</b>
          <span>لوحة الإدارة</span>
        </div>
      </div>
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className={"nav-link" + (path.startsWith(l.href) ? " active" : "")}>
          {l.icon}
          {l.label}
        </Link>
      ))}
      <div className="sidebar-foot stack">
        <div>
          {name}
          <div style={{ opacity: 0.75 }}>{role === "admin" ? "مدير" : "عمليات"}</div>
        </div>
        <button className="btn btn-sm" onClick={logout}>خروج</button>
      </div>
    </aside>
  );
}
