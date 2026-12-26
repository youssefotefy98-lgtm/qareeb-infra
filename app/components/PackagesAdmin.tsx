"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import { PKG_GROUPS, type Pkg } from "@/lib/packages";
import { useT } from "@/components/I18n";

type Row = { id: number; slug: string; name_ar: string; grp: Pkg["grp"]; service_id: number; sessions: number; every_days: number; discount: number; blurb: string | null; sort: number; active: boolean; services: { name_ar: string } | null };
type Svc = { id: number; name_ar: string };
type Edit = { name_ar: string; sessions: string; every_days: string; discount: string };

/** Prices page: the packages customers see, their size and discount */
export default function PackagesAdmin() {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Row[]>([]);
  const [prices, setPrices] = useState<Record<number, Pkg>>({});
  const [svcs, setSvcs] = useState<Svc[]>([]);
  const [edit, setEdit] = useState<Record<number, Edit>>({});
  const [add, setAdd] = useState({ service_id: "", grp: "aide", name_ar: "", sessions: "7", every_days: "1", discount: "10" });
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);

  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([
      supabase.from("packages").select("*, services(name_ar)").order("sort").order("id"),
      supabase.rpc("public_packages", {}),
      supabase.from("services").select("id, name_ar").eq("active", true).order("id"),
    ]);
    setRows((a.data as Row[]) || []);
    setPrices(Object.fromEntries(((b.data as Pkg[]) || []).map((p) => [p.id, p])));
    setSvcs((c.data as Svc[]) || []);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  const done = (error: unknown, ok: string) => { setMsg(error ? { kind: "danger", text: errorText(error) } : { kind: "success", text: ok }); if (!error) load(); };

  async function save(r: Row) {
    const e = edit[r.id]; if (!e) return;
    const d = Number(e.discount) / 100;
    if (!(d >= 0 && d < 0.5)) { setMsg({ kind: "danger", text: t("الخصم لازم يكون أقل من 50%") }); return; }
    const { error } = await supabase.from("packages").update({ name_ar: e.name_ar.trim(), sessions: Number(e.sessions), every_days: Number(e.every_days), discount: d }).eq("id", r.id);
    if (!error) setEdit((x) => { const y = { ...x }; delete y[r.id]; return y; });
    done(error, t("اتحفظ. الحجوزات الجديدة بس هتتحسب بيه."));
  }
  async function toggle(r: Row) {
    const { error } = await supabase.from("packages").update({ active: !r.active }).eq("id", r.id);
    done(error, r.active ? t("الباقة اتخفت من الموقع.") : t("الباقة ظهرت على الموقع."));
  }
  async function create() {
    const slug = `p-${Date.now().toString(36)}`;
    const { error } = await supabase.from("packages").insert({
      slug, service_id: Number(add.service_id), grp: add.grp, name_ar: add.name_ar.trim(), sessions: Number(add.sessions),
      every_days: Number(add.every_days), discount: Number(add.discount) / 100, sort: 90,
    });
    if (!error) setAdd({ ...add, name_ar: "" });
    done(error, t("الباقة اتضافت وظهرت على الموقع."));
  }

  return (
    <div className="card card-pad stack" style={{ marginTop: 12 }}>
      <b>{t("الباقات")}</b>
      <div className="small muted">{t("السعر = سعر الجلسة × عدد الجلسات − الخصم. نصيب الممرض بيتحسب من السعر بعد الخصم بنفس نسبته، والخصم مش بيتجمع مع أكواد الخصم.")}</div>
      {msg && <div className={"alert alert-" + msg.kind}>{msg.text}</div>}
      <div style={{ overflowX: "auto" }}>
        <table className="table">
          <thead><tr><th>{t("الباقة")}</th><th>{t("الجلسات")}</th><th>{t("كل كام يوم")}</th><th>{t("الخصم %")}</th><th>{t("السعر")}</th><th></th></tr></thead>
          <tbody>
            {all(PKG_GROUPS).flatMap((g) => rows.filter((r) => r.grp === g.key).map((r) => {
              const e = edit[r.id] || { name_ar: r.name_ar, sessions: String(r.sessions), every_days: String(r.every_days), discount: String(Math.round(Number(r.discount) * 1000) / 10) };
              const set = (k: keyof Edit, v: string) => setEdit((x) => ({ ...x, [r.id]: { ...e, [k]: v } }));
              const pr = prices[r.id];
              return (
                <tr key={r.id} style={{ opacity: r.active ? 1 : 0.5 }}>
                  <td style={{ minWidth: 260 }}>
                    <input className="input" style={{ minHeight: 34 }} value={e.name_ar} onChange={(ev) => set("name_ar", ev.target.value)} />
                    <div className="small muted">{g.title} · {t(r.services?.name_ar)}</div>
                  </td>
                  <td><input className="input" style={{ width: 70, minHeight: 34 }} type="number" min={2} max={60} value={e.sessions} onChange={(ev) => set("sessions", ev.target.value)} /></td>
                  <td><input className="input" style={{ width: 60, minHeight: 34 }} type="number" min={1} max={7} value={e.every_days} onChange={(ev) => set("every_days", ev.target.value)} /></td>
                  <td><input className="input" style={{ width: 70, minHeight: 34 }} type="number" min={0} max={49} step={1} value={e.discount} onChange={(ev) => set("discount", ev.target.value)} /></td>
                  <td className="small">{pr ? <><b>{money(pr.total)}</b><div className="muted">{t("{unit_price} للجلسة", { unit_price: money(pr.unit_price) })}</div></> : "—"}</td>
                  <td>
                    <div className="row" style={{ flexWrap: "nowrap" }}>
                      {edit[r.id] && <button className="btn btn-sm btn-primary" onClick={() => save(r)}>{t("حفظ")}</button>}
                      <button className="btn btn-sm btn-ghost" onClick={() => toggle(r)}>{r.active ? t("إخفاء") : t("إظهار")}</button>
                    </div>
                  </td>
                </tr>
              );
            }))}
          </tbody>
        </table>
      </div>
      <details>
        <summary className="small" style={{ cursor: "pointer", color: "var(--brand)", fontWeight: 600 }}>{t("+ باقة جديدة")}</summary>
        <div className="stack" style={{ marginTop: 10 }}>
          <div className="grid-2">
            <div className="field"><label>{t("الخدمة")}</label>
              <select className="select" value={add.service_id} onChange={(e) => setAdd({ ...add, service_id: e.target.value })}>
                <option value="">{t("اختار")}</option>{svcs.map((s) => <option key={s.id} value={s.id}>{t(s.name_ar)}</option>)}
              </select></div>
            <div className="field"><label>{t("القسم")}</label>
              <select className="select" value={add.grp} onChange={(e) => setAdd({ ...add, grp: e.target.value })}>
                {all(PKG_GROUPS).map((g) => <option key={g.key} value={g.key}>{g.title}</option>)}
              </select></div>
          </div>
          <div className="field"><label>{t("اسم الباقة")}</label><input className="input" value={add.name_ar} onChange={(e) => setAdd({ ...add, name_ar: e.target.value })} placeholder={t("مثلاً: باقة مساعد تمريض أسبوعين")} /></div>
          <div className="grid-3">
            <div className="field"><label>{t("الجلسات")}</label><input className="input" type="number" min={2} max={60} value={add.sessions} onChange={(e) => setAdd({ ...add, sessions: e.target.value })} /></div>
            <div className="field"><label>{t("كل كام يوم")}</label><input className="input" type="number" min={1} max={7} value={add.every_days} onChange={(e) => setAdd({ ...add, every_days: e.target.value })} /></div>
            <div className="field"><label>{t("الخصم %")}</label><input className="input" type="number" min={0} max={49} value={add.discount} onChange={(e) => setAdd({ ...add, discount: e.target.value })} /></div>
          </div>
          <button className="btn btn-sm" style={{ alignSelf: "flex-start" }} disabled={!add.service_id || add.name_ar.trim().length < 4} onClick={create}>{t("ضيف الباقة")}</button>
        </div>
      </details>
    </div>
  );
}
