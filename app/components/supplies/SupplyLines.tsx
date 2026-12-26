import { money } from "@/lib/format";
import type { SupplyLine } from "@/lib/supplies";

/** What is in the order and what the family pays the pharmacy */
export default function SupplyLines({ items, list, discount, fee, total }: { items: SupplyLine[]; list: number | null; discount: number | null; fee: number | null; total: number | null }) {
  return (
    <div>
      {items.map((i) => (
        <div key={i.name} className="price-row"><span>{i.name} <span className="muted">× {i.qty} {i.unit}</span></span><span>{i.price ? money(i.qty * Number(i.price)) : ""}</span></div>
      ))}
      {total !== null && <>
        {Number(discount) > 0 && <div className="price-row" style={{ borderTop: "1px solid var(--border)", marginTop: 6, paddingTop: 6 }}><span>السعر قبل الخصم</span><span>{money(list)}</span></div>}
        {Number(discount) > 0 && <div className="price-row" style={{ color: "var(--success)" }}><span>خصم للعميل</span><span>-{money(discount)}</span></div>}
        <div className="price-row"><span>التوصيل</span><span>{Number(fee) > 0 ? money(fee) : "مجاني"}</span></div>
        <div className="price-row total"><span>الإجمالي عند الاستلام</span><span>{money(total)}</span></div>
      </>}
    </div>
  );
}
