"use client";

import { money } from "@/lib/format";
import type { SupplyLine } from "@/lib/supplies";
import { useT } from "@/components/I18n";

/** What is in the order and what the family pays the pharmacy */
export default function SupplyLines({ items, list, discount, fee, total }: { items: SupplyLine[]; list: number | null; discount: number | null; fee: number | null; total: number | null }) {
  const { t } = useT();
  return (
    <div>
      {items.map((i) => (
        <div key={i.name} className="price-row"><span>{t(i.name)} <span className="muted">× {t(`{qty} ${i.unit}`, { qty: i.qty })}</span></span><span>{i.price ? money(i.qty * Number(i.price)) : ""}</span></div>
      ))}
      {total !== null && <>
        {Number(discount) > 0 && <div className="price-row" style={{ borderTop: "1px solid var(--border)", marginTop: 6, paddingTop: 6 }}><span>{t("السعر قبل الخصم")}</span><span>{money(list)}</span></div>}
        {Number(discount) > 0 && <div className="price-row" style={{ color: "var(--success)" }}><span>{t("خصم للعميل")}</span><span>-{money(discount)}</span></div>}
        <div className="price-row"><span>{t("التوصيل")}</span><span>{Number(fee) > 0 ? money(fee) : t("مجاني")}</span></div>
        <div className="price-row total"><span>{t("الإجمالي عند الاستلام")}</span><span>{money(total)}</span></div>
      </>}
    </div>
  );
}
