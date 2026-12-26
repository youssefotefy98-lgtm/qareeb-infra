"use client";
import Link from "@/components/LangLink";
import { usePathname } from "next/navigation";
import { useT } from "@/components/I18n";

const icon = (d: string) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);
const TABS = [
  { href: "/nurse", label: "الطلبات", d: "M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 0 0-4-5.7V5a2 2 0 1 0-4 0v.3A6 6 0 0 0 6 11v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0v1a3 3 0 1 1-6 0v-1" },
  { href: "/nurse/availability", label: "إتاحتي", d: "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 15l2 2 4-4" },
  { href: "/nurse/visits", label: "زياراتي", d: "M12 21s-7-6.1-7-11a7 7 0 1 1 14 0c0 4.9-7 11-7 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" },
  { href: "/nurse/points", label: "الترتيب", d: "M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" },
  { href: "/nurse/account", label: "حسابي", d: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" },
];

export default function NurseTabs() {
  const { all } = useT();
  const path = usePathname();
  return (
    <div className="tabbar">
      <nav>
        {all(TABS).map((t) => (
          <Link key={t.href} href={t.href} className={path === t.href ? "active" : ""}>
            {icon(t.d)}
            {t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
