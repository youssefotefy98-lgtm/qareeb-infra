"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import PaymentSettings from "@/components/PaymentSettings";
import CareSettings from "@/components/CareSettings";
import AutoPricing from "@/components/AutoPricing";
import PackagesAdmin from "@/components/PackagesAdmin";
import { useT } from "@/components/I18n";

type Service = { id: number; name_ar: string; kind: string; category: string; hours: number; active: boolean };
type Rule = { id: number; service_id: number; zone_id: number | null; base_price: number; hour_fee: number; nurse_share: number; urgent_markup: number; valid_from: string };
type Setting = { key: string; value: unknown };

const KIND: Record<string, string> = { quick: "زيارة سريعة", shift_12: "12 ساعة", shift_24: "24 ساعة", package: "باقة" };

export default function PricingBoard() {
  const { t: say, all } = useT();
  const supabase = supabaseBrowser();
  const [services, setServices] = useState<Service[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [tax, setTax] = useState("0");
  const [wa, setWa] = useState("");
  const [auto, setAuto] = useState("3");
  const [edit, setEdit] = useState<Record<number, { price: string; share: string; urgent: string }>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);

  const load = useCallback(async () => {
    const [s, r, t] = await Promise.all([
      supabase.from("services").select("id, name_ar, kind, category, hours, active").order("kind").order("id"),
      supabase.from("price_rules").select("*").is("zone_id", null).order("valid_from", { ascending: false }).order("id", { ascending: false }),
      supabase.from("settings").select("key, value").eq("key", "tax_rate").maybeSingle(),
    ]);
    setServices((s.data as Service[]) || []);
    setRules((r.data as Rule[]) || []);
    setTax(String(Math.round(Number((t.data as Setting | null)?.value ?? 0) * 1000) / 10));
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  const current = (sid: number) => rules.find((r) => r.service_id === sid);

  async function save(s: Service) {
    const e = edit[s.id]; const cur = current(s.id);
    if (!e) return;
    setBusy(true); setMsg(null);
    const { error } = await supabase.from("price_rules").insert({
      service_id: s.id, zone_id: null, base_price: Number(e.price), hour_fee: 0, discount: 0,
      nurse_share: Number(e.share) / 100, urgent_markup: Number(e.urgent) / 100,
      valid_from: new Date().toISOString().slice(0, 10),
    });
    setBusy(false);
    if (error) setMsg({ kind: "danger", text: errorText(error) });
    else {
      setMsg({ kind: "success", text: say("اتغير سعر {name_ar} من {base_price} لـ {price}. الطلبات الجديدة بس هتتحسب بيه.", { name_ar: say(s.name_ar), base_price: money(cur?.base_price), price: money(e.price) }) });
      setEdit((x) => { const y = { ...x }; delete y[s.id]; return y; });
      load();
    }
  }

  async function toggle(s: Service) {
    const { error } = await supabase.from("services").update({ active: !s.active }).eq("id", s.id);
    if (error) setMsg({ kind: "danger", text: errorText(error) }); else load();
  }

  useEffect(() => {
    supabase.from("settings").select("value").eq("key", "support_whatsapp").maybeSingle()
      .then(({ data }: { data: { value: unknown } | null }) => setWa(String(data?.value ?? "")));
    supabase.from("settings").select("value").eq("key", "auto_offer_count").maybeSingle()
      .then(({ data }: { data: { value: unknown } | null }) => setAuto(String(data?.value ?? "3")));
  }, [supabase]);

  async function saveAuto(v: string) {
    setAuto(v);
    const { error } = await supabase.from("settings").upsert({ key: "auto_offer_count", value: Number(v) });
    setMsg(error ? { kind: "danger", text: errorText(error) } : { kind: "success",
      text: v === "0" ? say("الإرسال التلقائي اتقفل. أي طلب جديد هيستنى لحد ما تختار الممرض بنفسك.") : say("أي طلب جديد من الموقع أو البوت هيتبعت لأقرب {v} ممرضين متاحين.", { v }) });
  }

  async function saveWa() {
    const clean = wa.replace(/[^0-9]/g, "");
    if (clean && !/^(20)?0?1[0125][0-9]{8}$/.test(clean)) { setMsg({ kind: "danger", text: say("رقم الموبايل مش صحيح") }); return; }
    const { error } = await supabase.from("settings").upsert({ key: "support_whatsapp", value: clean });
    setMsg(error ? { kind: "danger", text: errorText(error) } : { kind: "success", text: clean ? say("الرقم اتحفظ وهيظهر على موقع العميل وفي زرار الطوارئ.") : say("اتشال الرقم من الموقع.") });
  }

  async function saveTax() {
    const { error } = await supabase.from("settings").update({ value: Number(tax) / 100 }).eq("key", "tax_rate");
    setMsg(error ? { kind: "danger", text: errorText(error) } : { kind: "success", text: Number(tax) > 0 ? say("الضريبة {tax}% هتتضاف على الطلبات الجديدة.", { tax }) : say("مفيش ضريبة على الطلبات الجديدة.") });
  }

  return (
    <>
      <div className="page-head">
        <div><h1>{say("الأسعار والخدمات")}</h1><div className="muted small">{say("أي تغيير بيطبق على الطلبات الجديدة بس، والقديمة بتفضل بسعرها")}</div></div>
      </div>
      {msg && <div className={"alert alert-" + msg.kind} style={{ marginBottom: 12 }}>{msg.text}</div>}
      <div className="card" style={{ overflowX: "auto", marginBottom: 16 }}>
        <table className="table">
          <thead><tr><th>{say("الخدمة")}</th><th>{say("النوع##type")}</th><th>{say("السعر للعميل")}</th><th>{say("نسبة الممرض")}</th><th>{say("زيادة العاجل")}</th><th>{say("الممرض / {brand}")}</th><th></th></tr></thead>
          <tbody>
            {services.map((s) => {
              const cur = current(s.id);
              const e = edit[s.id] || { price: String(cur?.base_price ?? ""), share: String(Math.round(Number(cur?.nurse_share ?? 0.75) * 100)), urgent: String(Math.round(Number(cur?.urgent_markup ?? 0) * 100)) };
              const changed = !!edit[s.id];
              const price = Number(e.price || 0); const share = Number(e.share || 0) / 100;
              const set = (k: "price" | "share" | "urgent", v: string) => setEdit((x) => ({ ...x, [s.id]: { ...e, [k]: v } }));
              return (
                <tr key={s.id} style={{ opacity: s.active ? 1 : 0.5 }}>
                  <td><b>{say(s.name_ar)}</b>{!s.active && <div className="small muted">{say("مخفية من الحجز")}</div>}</td>
                  <td className="small">{all(KIND)[s.kind]}</td>
                  <td><input className="input" style={{ width: 100, minHeight: 34 }} type="number" min={0} step={10} value={e.price} onChange={(ev) => set("price", ev.target.value)} /></td>
                  <td><div className="row" style={{ flexWrap: "nowrap" }}><input className="input" style={{ width: 70, minHeight: 34 }} type="number" min={50} max={95} value={e.share} onChange={(ev) => set("share", ev.target.value)} />%</div></td>
                  <td><div className="row" style={{ flexWrap: "nowrap" }}><input className="input" style={{ width: 70, minHeight: 34 }} type="number" min={0} max={100} value={e.urgent} onChange={(ev) => set("urgent", ev.target.value)} />%</div></td>
                  <td className="small">{money(price * share)} / {money(price * (1 - share))}</td>
                  <td>
                    <div className="row" style={{ flexWrap: "nowrap" }}>
                      {changed && <button className="btn btn-sm btn-primary" disabled={busy || !price} onClick={() => save(s)}>{say("حفظ")}</button>}
                      <button className="btn btn-sm btn-ghost" onClick={() => toggle(s)}>{s.active ? say("إخفاء") : say("إظهار")}</button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="card card-pad row" style={{ alignItems: "flex-end" }}>
        <div className="field" style={{ width: 160 }}>
          <label>{say("الضريبة على العميل %")}</label>
          <input className="input" type="number" min={0} max={30} step={0.5} value={tax} onChange={(e) => setTax(e.target.value)} />
        </div>
        <button className="btn" onClick={saveTax}>{say("حفظ الضريبة")}</button>
        <span className="small muted">{say("دلوقتي 0 لحد ما المحاسب يأكد.")}</span>
      </div>
      <AutoPricing />
      <PackagesAdmin />
      <PaymentSettings />
      <CareSettings />
      <div className="card card-pad stack" style={{ marginTop: 12 }}>
        <b>{say("إرسال الطلبات الجديدة للممرضين")}</b>
        <div className="small muted">{say("الطلبات اللي جاية من الموقع أو البوت بتتبعت على التطبيق لأقرب ممرضين متاحين ورقهم متراجع. أول واحد يقول متاح ياخده، وانت بتأكد عليه يتحرك.")}</div>
        <div className="row">
          {[["0", say("مقفول، أنا هختار")], ["1", say("لأقرب ممرض")], ["3", say("لأقرب 3")], ["5", say("لأقرب 5")]].map(([v, l]) => (
            <button key={v} className={"btn btn-sm" + (auto === v ? " btn-primary" : "")} onClick={() => saveAuto(v)}>{l}</button>
          ))}
        </div>
      </div>
      <div className="card card-pad row" style={{ alignItems: "flex-end", marginTop: 12 }}>
        <div className="field" style={{ width: 220 }}>
          <label>{say("رقم واتساب خدمة العملاء")}</label>
          <input className="input ltr" style={{ display: "block" }} inputMode="tel" placeholder="01xxxxxxxxx" value={wa} onChange={(e) => setWa(e.target.value)} />
        </div>
        <button className="btn" onClick={saveWa}>{say("حفظ الرقم")}</button>
        <span className="small muted">{say("بيظهر للعملاء على الموقع ولينك المتابعة، وللممرضين في زرار الطوارئ. سيبه فاضي لحد ما يبقى فيه رقم ل{brand}.")}</span>
      </div>
    </>
  );
}
