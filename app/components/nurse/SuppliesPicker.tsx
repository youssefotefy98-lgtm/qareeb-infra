"use client";

export type SupplyItem = { id: number; name_ar: string; unit: string; max_qty: number };

/** In the visit report: tap what is running out, then the quantity. The list comes from management; nothing can be typed in. */
export default function SuppliesPicker({ items, picked, onChange, female }: {
  items: SupplyItem[]; picked: Record<string, number>; onChange: (v: Record<string, number>) => void; female: boolean;
}) {
  const set = (id: number, qty: number) => {
    const next = { ...picked };
    if (qty > 0) next[id] = qty; else delete next[id];
    onChange(next);
  };
  const chosen = items.filter((i) => picked[i.id]);
  return (
    <section className="stack" aria-label="مستلزمات ناقصة" style={{ gap: 8 }}>
      <h3 className="section-title" style={{ margin: 0 }}>مستلزمات ناقصة عند المريض (اختياري)</h3>
      <div className="small muted">{female ? "اختاري" : "اختار"} اللي المريض محتاجه فعلاً بس. الأهل هيشوفوا السعر ومش هنطلب حاجة غير لما يوافقوا. الأدوية مش من هنا، دي بروشتة الدكتور.</div>
      <div className="row" style={{ gap: 6 }}>
        {items.map((i) => (
          <button key={i.id} type="button" aria-pressed={!!picked[i.id]} className={"btn btn-sm" + (picked[i.id] ? " btn-primary" : "")} onClick={() => set(i.id, picked[i.id] ? 0 : 1)}>{i.name_ar}</button>
        ))}
      </div>
      {chosen.map((i) => (
        <div key={i.id} className="row-between">
          <b>{i.name_ar}</b>
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <button type="button" className="btn btn-sm" aria-label={`قلل ${i.name_ar}`} onClick={() => set(i.id, picked[i.id] - 1)}>−</button>
            <span style={{ minWidth: 64, textAlign: "center" }}>{picked[i.id]} {i.unit}</span>
            <button type="button" className="btn btn-sm" aria-label={`زوّد ${i.name_ar}`} disabled={picked[i.id] >= i.max_qty} onClick={() => set(i.id, picked[i.id] + 1)}>+</button>
          </div>
        </div>
      ))}
    </section>
  );
}
