import Link from "next/link";
import { BRAND } from "@/lib/site";

export default function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <div className="lp" style={{ paddingBottom: 0 }}>
      <div className="legal">
        <Link href="/" className="row" style={{ gap: 8, marginBottom: 18, color: "var(--ink)" }}>
          <img src="/logo.svg" alt={BRAND.ar} style={{ height: 44, width: "auto" }} />
        </Link>
        <h1>{title}</h1>
        <div className="muted small">آخر تحديث: {updated}</div>
        {children}
        <p style={{ marginTop: 30 }}><Link href="/book" className="btn btn-primary">اطلب ممرض</Link></p>
      </div>
    </div>
  );
}
