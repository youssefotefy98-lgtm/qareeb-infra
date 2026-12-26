import Link from "@/components/LangLink";
import { cadence, pct } from "@/lib/packages";
import type { PublicPkg } from "@/lib/public-data";
import { getT } from "@/lib/i18n-server";

/** Package offer cards for public pages: what the package covers and its discount, never the amount */
export default async function PackageCards({ list, refCode }: { list: PublicPkg[]; refCode?: string | null }) {
  const { t, lang } = await getT();
  return (
    <div className="pk-grid">
      {list.map((p) => (
        <Link key={p.slug} href={`/book?package=${p.slug}${refCode ? `&ref=${encodeURIComponent(refCode)}` : ""}`} className="pk-card">
          <div className="pk-top">
            <span className="pk-save">{t("وفّر {discount}", { discount: pct(p.discount) })}</span>
            <span className="small muted">{cadence(p, lang)}</span>
          </div>
          <b className="pk-name">{t(p.name_ar)}</b>
          {p.blurb && <p>{t(p.blurb)}</p>}
          <div className="small muted">{t("خصم {discount} عن الجلسات المنفصلة · بتدفع أسبوع بأسبوع", { discount: pct(p.discount) })}</div>
          <span className="lp-price">{t("احجز الباقة ←")}</span>
        </Link>
      ))}
    </div>
  );
}
