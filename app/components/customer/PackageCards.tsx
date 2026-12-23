import Link from "next/link";
import { cadence, pct } from "@/lib/packages";
import type { PublicPkg } from "@/lib/public-data";

/** Package offer cards for public pages: what the package covers and its discount, never the amount */
export default function PackageCards({ list, refCode }: { list: PublicPkg[]; refCode?: string | null }) {
  return (
    <div className="pk-grid">
      {list.map((p) => (
        <Link key={p.slug} href={`/book?package=${p.slug}${refCode ? `&ref=${encodeURIComponent(refCode)}` : ""}`} className="pk-card">
          <div className="pk-top">
            <span className="pk-save">وفّر {pct(p.discount)}</span>
            <span className="small muted">{cadence(p)}</span>
          </div>
          <b className="pk-name">{p.name_ar}</b>
          {p.blurb && <p>{p.blurb}</p>}
          <div className="small muted">خصم {pct(p.discount)} عن الجلسات المنفصلة · بتدفع أسبوع بأسبوع</div>
          <span className="lp-price">احجز الباقة ←</span>
        </Link>
      ))}
    </div>
  );
}
