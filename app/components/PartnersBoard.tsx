"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { dateTime, errorText, money } from "@/lib/format";
import { useT } from "@/components/I18n";

type Summary = {
  partner_id: string; name: string; kind: "pharmacy" | "clinic"; code: string; commission_rate: number; active: boolean;
  owed: number; owed_requests: number; paid: number; this_month: number;
  total_requests: number; completed_requests: number; last_paid_at: string | null;
};
type Settlement = { id: string; amount: number; items: number; method: string | null; paid_at: string; partners: { name: string } | null };
type Zone = { id: number; name_ar: string };

const KIND = { pharmacy: "صيدلية", clinic: "عيادة" };
const METHOD: Record<string, string> = { cash: "كاش", instapay: "إنستاباي", transfer: "تحويل بنكي" };

export default function PartnersBoard() {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Summary[]>([]);
  const [history, setHistory] = useState<Settlement[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ kind: "pharmacy", name: "", code: "", phone: "", zoneId: "", rate: "5" });

  const load = useCallback(async () => {
    const [s, h] = await Promise.all([
      supabase.from("partner_commission_summary").select("*").order("owed", { ascending: false }),
      supabase.from("partner_settlements").select("id, amount, items, method, paid_at, partners(name)").order("paid_at", { ascending: false }).limit(20),
    ]);
    if (s.error) setMsg({ kind: "danger", text: errorText(s.error) });
    setRows((s.data as Summary[]) || []);
    setHistory((h.data as unknown as Settlement[]) || []);
  }, [supabase]);

  useEffect(() => {
    load();
    supabase.from("zones").select("id, name_ar").eq("active", true).order("id").then(({ data }: { data: Zone[] | null }) => setZones(data || []));
  }, [supabase, load]);

  async function act(fn: () => Promise<{ error: unknown }>, ok: string) {
    setBusy(true); setMsg(null);
    const { error } = await fn();
    setBusy(false);
    if (error) setMsg({ kind: "danger", text: errorText(error) });
    else { setMsg({ kind: "success", text: ok }); load(); }
  }

  const addPartner = (e: React.FormEvent) => {
    e.preventDefault();
    act(async () => {
      const r = await supabase.from("partners").insert({
        kind: form.kind, name: form.name.trim(), code: form.code.trim().toUpperCase(), phone: form.phone.trim() || null,
        zone_id: form.zoneId ? Number(form.zoneId) : null, commission_rate: Number(form.rate) / 100,
      });
      if (!r.error) { setShowAdd(false); setForm({ kind: "pharmacy", name: "", code: "", phone: "", zoneId: "", rate: "5" }); }
      return r;
    }, t("اتضاف الشريك."));
  };

  const saveRate = (id: string, pct: string) =>
    act(() => supabase.from("partners").update({ commission_rate: Number(pct) / 100 }).eq("id", id), t("اتعدلت النسبة. الطلبات الجديدة بس هتتحسب بيها."));

  const toggle = (r: Summary) =>
    act(() => supabase.from("partners").update({ active: !r.active }).eq("id", r.partner_id), r.active ? t("الشريك اتوقف.") : t("الشريك اتفعّل."));

  const settle = (r: Summary, method: string) => {
    if (!confirm(t("هتحاسب {name} على {owed} ({owed_requests} طلب) {x}. تمام؟", { name: r.name, owed: money(r.owed), owed_requests: r.owed_requests, x: all(METHOD)[method] }))) return;
    act(() => supabase.rpc("settle_partner", { p_partner: r.partner_id, p_method: method }), t("اتسجل إن {name} اتحاسب.", { name: r.name }));
  };

  const totalOwed = rows.reduce((a, r) => a + Number(r.owed), 0);
  const totalMonth = rows.reduce((a, r) => a + Number(r.this_month), 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t("الشركاء والعمولات")}</h1>
          <div className="muted small">{t("العمولة بتتحسب من سعر الطلب بعد الخصم، وبتتخصم من نصيب {brand}. بتبقى مستحقة لما الزيارة تخلص.")}</div>
        </div>
        <button className="btn btn-primary" onClick={() => setShowAdd((v) => !v)}>{t("+ شريك جديد")}</button>
      </div>
      {msg && <div className={"alert alert-" + msg.kind} style={{ marginBottom: 12 }}>{msg.text}</div>}

      <div className="grid-3" style={{ marginBottom: 16 }}>
        <div className="card stat"><span className="muted small">{t("مستحق للشركاء دلوقتي")}</span><b>{money(totalOwed)}</b></div>
        <div className="card stat"><span className="muted small">{t("عمولات الشهر ده")}</span><b>{money(totalMonth)}</b></div>
        <div className="card stat"><span className="muted small">{t("شركاء شغالين")}</span><b>{rows.filter((r) => r.active).length}</b></div>
      </div>

      {showAdd && (
        <form className="card card-pad stack" style={{ marginBottom: 16 }} onSubmit={addPartner}>
          <h2>{t("شريك جديد")}</h2>
          <div className="grid-3">
            <div className="field"><label>{t("النوع##type")}</label>
              <select className="select" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                <option value="pharmacy">{t("صيدلية")}</option><option value="clinic">{t("عيادة")}</option>
              </select></div>
            <div className="field"><label>{t("الاسم")}</label>
              <input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div className="field"><label>{t("الكود (للعميل)")}</label>
              <input className="input ltr" style={{ display: "block" }} required pattern="[A-Za-z0-9]{3,12}" title={t("حروف إنجليزي وأرقام، من 3 لـ 12")}
                value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="NOOR12" /></div>
          </div>
          <div className="grid-3">
            <div className="field"><label>{t("الموبايل")}</label>
              <input className="input" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
            <div className="field"><label>{t("المنطقة")}</label>
              <select className="select" value={form.zoneId} onChange={(e) => setForm({ ...form, zoneId: e.target.value })}>
                <option value="">—</option>{zones.map((z) => <option key={z.id} value={z.id}>{t(z.name_ar)}</option>)}
              </select></div>
            <div className="field"><label>{t("العمولة %")}</label>
              <input className="input" type="number" min={0} max={15} step={0.5} required value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })} /></div>
          </div>
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="btn" onClick={() => setShowAdd(false)}>{t("إلغاء")}</button>
            <button className="btn btn-primary" disabled={busy}>{t("إضافة")}</button>
          </div>
        </form>
      )}

      <div className="card" style={{ overflowX: "auto", marginBottom: 16 }}>
        <table className="table">
          <thead>
            <tr><th>{t("الشريك")}</th><th>{t("الكود")}</th><th>{t("العمولة")}</th><th>{t("الطلبات")}</th><th>{t("الشهر ده")}</th><th>{t("اتدفع")}</th><th>{t("مستحق")}</th><th></th></tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={8} className="empty">{t("لسه مفيش شركاء")}</td></tr>}
            {rows.map((r) => (
              <PartnerRow key={r.partner_id} r={r} busy={busy} onRate={saveRate} onToggle={toggle} onSettle={settle} />
            ))}
          </tbody>
        </table>
      </div>

      <div className="card card-pad">
        <h2 style={{ marginBottom: 10 }}>{t("آخر المحاسبات")}</h2>
        {history.length === 0 ? <div className="muted">{t("لسه مفيش محاسبات")}</div> : (
          <table className="table">
            <thead><tr><th>{t("الشريك")}</th><th>{t("المبلغ")}</th><th>{t("عدد الطلبات")}</th><th>{t("الطريقة")}</th><th>{t("التاريخ")}</th></tr></thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.id}><td>{h.partners?.name}</td><td>{money(h.amount)}</td><td>{h.items}</td><td>{all(METHOD)[h.method || ""] || h.method || "—"}</td><td>{dateTime(h.paid_at)}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

function PartnerRow({ r, busy, onRate, onToggle, onSettle }: {
  r: Summary; busy: boolean;
  onRate: (id: string, pct: string) => void; onToggle: (r: Summary) => void; onSettle: (r: Summary, method: string) => void;
}) {
  const { t, all } = useT();
  const [rate, setRate] = useState(String(Math.round(Number(r.commission_rate) * 1000) / 10));
  const [method, setMethod] = useState("instapay");
  const changed = Number(rate) !== Math.round(Number(r.commission_rate) * 1000) / 10;
  return (
    <tr style={{ opacity: r.active ? 1 : 0.55 }}>
      <td><b>{r.name}</b><div className="small muted">{all(KIND)[r.kind]}{!r.active && t(" · موقوف")}</div></td>
      <td><span className="ltr">{r.code}</span></td>
      <td>
        <div className="row" style={{ flexWrap: "nowrap" }}>
          <input className="input" style={{ width: 70, minHeight: 34 }} type="number" min={0} max={15} step={0.5} value={rate} onChange={(e) => setRate(e.target.value)} />
          <span>%</span>
          {changed && <button className="btn btn-sm" disabled={busy} onClick={() => onRate(r.partner_id, rate)}>{t("حفظ")}</button>}
        </div>
      </td>
      <td>{r.completed_requests} / {r.total_requests}<div className="small muted">{t("خلصت / الكل")}</div></td>
      <td>{money(r.this_month)}</td>
      <td>{money(r.paid)}<div className="small muted">{r.last_paid_at ? t("آخر مرة ") + dateTime(r.last_paid_at) : ""}</div></td>
      <td><b>{money(r.owed)}</b><div className="small muted">{t("{owed_requests} طلب", { owed_requests: r.owed_requests })}</div></td>
      <td>
        <div className="row" style={{ flexWrap: "nowrap" }}>
          {Number(r.owed) > 0 && (
            <>
              <select className="select" style={{ width: 110, minHeight: 34 }} value={method} onChange={(e) => setMethod(e.target.value)}>
                <option value="instapay">{t("إنستاباي")}</option><option value="cash">{t("كاش")}</option><option value="transfer">{t("تحويل")}</option>
              </select>
              <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => onSettle(r, method)}>{t("حاسب")}</button>
            </>
          )}
          <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => onToggle(r)}>{r.active ? t("إيقاف") : t("تفعيل")}</button>
        </div>
      </td>
    </tr>
  );
}
