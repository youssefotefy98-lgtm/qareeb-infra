import Link from "next/link";
import { money } from "@/lib/format";
import { cadence, pct, type Pkg } from "@/lib/packages";

/** Package offer cards (server-rendered, so prices sit in the HTML search engines read) */
export default function PackageCards({ list, refCode }: { list: Pkg[]; refCode?: string | null }) {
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
          <div className="pk-price">
            <span className="pk-total">{money(p.total)}</span>
            <s className="small muted">{money(p.list_total)}</s>
          </div>
          <div className="small muted">{money(p.unit_price)} {p.kind === "quick" ? "للجلسة" : "لليوم"} بدل {money(p.single_price)} · بتدفع أول أسبوع {money(p.first_payment)}</div>
          <span className="lp-price">احجز الباقة ←</span>
        </Link>
      ))}
    </div>
  );
}
