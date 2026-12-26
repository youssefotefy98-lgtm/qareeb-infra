"use client";

import { useState } from "react";
import Link from "@/components/LangLink";
import { supabaseBrowser } from "@/lib/supabase/client";
import { money } from "@/lib/format";
import { DISTRICTS } from "@/lib/districts";
import { useT } from "@/components/I18n";

export type Item = { id: number; name_ar: string; unit: string; active: boolean };
export type Pharmacy = {
  id: string; name: string; phone: string | null; active: boolean; supplies_active: boolean; districts: string[]; supply_discount: number; customer_discount: number;
  delivery_fee: number; delivery_minutes: number; lat: number | null; lng: number | null; prices: Record<string, { price: number; available: boolean }>;
  delivered: number; declined: number; accept_minutes: number | null; owed: number;
};
type Run = (fn: () => PromiseLike<{ error: unknown }>, ok: string) => Promise<boolean>;

/** The agreement with each pharmacy: where it delivers, the discount and how it is shared, and its prices */
export default function PharmacyTerms({ items, pharmacies, busy, run }: { items: Item[]; pharmacies: Pharmacy[]; busy: boolean; run: Run }) {
  const { t, all } = useT();
  const [open, setOpen] = useState<string | null>(null);
  const supabase = supabaseBrowser();
  const active = items.filter((i) => i.active);
  const settle = (p: Pharmacy) => confirm(t("{name} دفعت ل{brand} {owed}؟", { name: p.name, owed: money(p.owed) })) && run(() => supabase.rpc("settle_pharmacy", { p_pharmacy: p.id, p_amount: p.owed }), t("اتسجل إن {name} حاسبت.", { name: p.name }));
  return (
    <div className="stack">
      <div className="small muted">{t("الصيدلية الجديدة بتتضاف من")}{" "}<Link href="/admin/partners">{t("الشركاء والعمولات")}</Link>{t("، وبعدها اتفاق المستلزمات بيتكتب هنا.")}</div>
      {pharmacies.length === 0 && <div className="card empty">{t("لسه مفيش صيدليات.")}</div>}
      {pharmacies.map((p) => {
        const priced = active.filter((i) => p.prices[i.id]?.available).length;
        return (
          <article key={p.id} className="card card-pad stack" style={{ gap: 10 }}>
            <div className="row-between">
              <div><b>{p.name}</b><div className="small muted">{p.districts.length ? all(p.districts).join(t("، ")) : t("المناطق لسه ماتحددتش")}</div></div>
              <span className={"chip " + (p.supplies_active && p.active ? "chip-success" : "")}>{!p.active ? t("الشريك موقوف") : p.supplies_active ? t("بتستقبل طلبات") : t("مش بتستقبل طلبات")}</span>
            </div>
            <div className="small">
              {t("أسعار {priced} من {length} صنف · خصمها {supply_discount}%: للعميل {customer_discount}% ول{brand} {x}% · وصّلت {delivered}، واعتذرت {declined}{x2}", { priced, length: active.length, supply_discount: pct(p.supply_discount), customer_discount: pct(p.customer_discount), x: pct(p.supply_discount - p.customer_discount), delivered: p.delivered, declined: p.declined, x2: p.accept_minutes !== null ? t(" · بتقبل في {accept_minutes} دقيقة", { accept_minutes: p.accept_minutes }) : "" })}
            </div>
            <div className="row">
              <button className="btn btn-sm" onClick={() => setOpen(open === p.id ? null : p.id)}>{open === p.id ? t("قفل") : t("الاتفاق والأسعار")}</button>
              {Number(p.owed) > 0 && <button className="btn btn-sm" disabled={busy} onClick={() => settle(p)}>{t("عليها {owed}، سجّل إنها دفعت", { owed: money(p.owed) })}</button>}
            </div>
            {open === p.id && <Terms p={p} items={active} busy={busy} run={run} />}
          </article>
        );
      })}
    </div>
  );
}

const pct = (x: number) => Math.round(Number(x) * 1000) / 10;

function Terms({ p, items, busy, run }: { p: Pharmacy; items: Item[]; busy: boolean; run: Run }) {
  const { t } = useT();
  const supabase = supabaseBrowser();
  const [f, setF] = useState({
    districts: p.districts.join("، "), supply: String(pct(p.supply_discount)), customer: String(pct(p.customer_discount)), fee: String(Number(p.delivery_fee)),
    minutes: String(p.delivery_minutes), phone: p.phone || "", active: p.supplies_active, place: p.lat !== null ? `${p.lat}, ${p.lng}` : "",
  });
  const [prices, setPrices] = useState<Record<string, { price: string; available: boolean }>>(
    Object.fromEntries(items.map((i) => [i.id, { price: p.prices[i.id] ? String(Number(p.prices[i.id].price)) : "", available: p.prices[i.id]?.available ?? true }])));
  const [error, setError] = useState("");
  const districts = f.districts.split(/[,،\n]/).map((d) => d.trim()).filter(Boolean);
  const unknown = districts.filter((d) => !DISTRICTS.includes(d));
  const point = f.place.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,،]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);

  async function save() {
    if (Number(f.customer) > Number(f.supply)) { setError(t("خصم العميل مايزيدش عن خصم الصيدلية")); return; }
    if (f.active && !f.phone.trim()) { setError(t("اكتب رقم واتساب الصيدلية، الطلبات بتوصلها عليه")); return; }
    if (f.active && !districts.length && !point) { setError(t("اكتب المناطق اللي بتوصّلها، أو مكانها على الخريطة")); return; }
    if (f.place.trim() && !point) { setError(t("المكان بيتكتب كده: 30.02, 31.47 (انسخه من خرايط جوجل)")); return; }
    setError("");
    await run(async () => {
      // an emptied price stays saved but unavailable, so earlier orders keep making sense
      const rows = items.filter((i) => Number(prices[i.id].price) > 0 || p.prices[i.id]).map((i) => ({
        pharmacy_id: p.id, item_id: i.id, price: Number(prices[i.id].price) || p.prices[i.id].price, available: Number(prices[i.id].price) > 0 && prices[i.id].available, updated_at: new Date().toISOString() }));
      if (rows.length) { const r = await supabase.from("pharmacy_prices").upsert(rows); if (r.error) return r; }
      return supabase.from("partners").update({
        districts, supply_discount: Number(f.supply) / 100, customer_discount: Number(f.customer) / 100, delivery_fee: Number(f.fee), delivery_minutes: Number(f.minutes),
        phone: f.phone.trim() || null, supplies_active: f.active, lat: point ? Number(point[1]) : null, lng: point ? Number(point[2]) : null }).eq("id", p.id);
    }, t("اتحفظ اتفاق {name}. الطلبات اللي اتبعتت قبل كده سعرها زي ما هو.", { name: p.name }));
  }
  const field = (label: string, key: "phone" | "supply" | "customer" | "fee" | "minutes" | "place", props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="field"><label htmlFor={p.id + key}>{label}</label><input id={p.id + key} className="input" value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} {...props} /></div>
  );
  return (
    <div className="stack" style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }} onChange={() => setError("")}>
      <div className="field"><label htmlFor={p.id + "d"}>{t("المناطق اللي بتوصّلها (افصل بفاصلة)")}</label>
        <input id={p.id + "d"} className="input" value={f.districts} onChange={(e) => setF({ ...f, districts: e.target.value })} placeholder={t("التجمع الخامس، الرحاب")} />
        {unknown.length > 0 && <span className="small muted">{t("{x}: اتأكد إن الاسم مكتوب زي ما العملاء بيكتبوه.", { x: unknown.join("، ") })}</span>}</div>
      <div className="grid-3">
        {field(t("خصم الصيدلية لينا %"), "supply", { type: "number", min: 0, max: 50, step: 0.5 })}
        {field(t("منه للعميل %"), "customer", { type: "number", min: 0, max: 50, step: 0.5 })}
        <div className="field"><label>{t("والباقي ل{brand}")}</label><div style={{ paddingTop: 8 }}><b>{Math.max(0, Math.round((Number(f.supply) - Number(f.customer)) * 10) / 10)}%</b></div></div>
        {field(t("التوصيل (جنيه)"), "fee", { type: "number", min: 0 })}
        {field(t("بتوصّل خلال (دقيقة)"), "minutes", { type: "number", min: 10, max: 1440 })}
        {field(t("واتساب الصيدلية"), "phone", { inputMode: "tel" })}
      </div>
      {field(t("مكانها على الخريطة (اختياري)"), "place", { placeholder: "30.02, 31.47", dir: "ltr" })}
      <h3 className="section-title" style={{ margin: 0 }}>{t("أسعارها قبل الخصم")}</h3>
      <div className="grid-2">
        {items.map((i) => (
          <div key={i.id} className="row-between">
            <label htmlFor={p.id + i.id} style={{ flex: 1 }}>{t(i.name_ar)} <span className="small muted">({t(`{qty} ${i.unit}`, { qty: 1 })})</span></label>
            <input id={p.id + i.id} className="input" style={{ width: 84 }} type="number" min={0} step={0.5} value={prices[i.id].price} onChange={(e) => setPrices({ ...prices, [i.id]: { ...prices[i.id], price: e.target.value } })} placeholder="—" />
            <label className="small" style={{ display: "flex", gap: 4, alignItems: "center" }}><input type="checkbox" checked={prices[i.id].available} onChange={(e) => setPrices({ ...prices, [i.id]: { ...prices[i.id], available: e.target.checked } })} />{t("موجود")}</label>
          </div>
        ))}
      </div>
      <label className="row"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />{t("الصيدلية بتستقبل طلبات مستلزمات")}</label>
      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      <button className="btn btn-primary" disabled={busy} onClick={save}>{t("احفظ الاتفاق والأسعار")}</button>
    </div>
  );
}
