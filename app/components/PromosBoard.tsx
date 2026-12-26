"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import { useT } from "@/components/I18n";

type Promo = {
  code: string; kind: "percent" | "amount"; value: number; max_discount: number | null;
  starts_on: string; ends_on: string | null; max_uses: number | null; used_count: number; active: boolean; note: string | null;
};

const blank = { code: "", kind: "percent", value: "10", max: "", ends: "", uses: "", note: "" };

export default function PromosBoard() {
  const { t } = useT();
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Promo[]>([]);
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("promo_codes").select("*").order("created_at", { ascending: false });
    if (error) setMsg({ kind: "danger", text: errorText(error) });
    setRows((data as Promo[]) || []);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const { error } = await supabase.from("promo_codes").insert({
      code: f.code.trim().toUpperCase(), kind: f.kind, value: Number(f.value),
      max_discount: f.kind === "percent" && f.max ? Number(f.max) : null,
      ends_on: f.ends || null, max_uses: f.uses ? Number(f.uses) : null, note: f.note || null,
    });
    setBusy(false);
    if (error) setMsg({ kind: "danger", text: error.code === "23505" ? t("الكود ده موجود قبل كده") : errorText(error) });
    else { setF(blank); setMsg({ kind: "success", text: t("الكود اتعمل وجاهز يتستخدم.") }); load(); }
  }

  async function toggle(p: Promo) {
    const { error } = await supabase.from("promo_codes").update({ active: !p.active }).eq("code", p.code);
    if (error) setMsg({ kind: "danger", text: errorText(error) }); else load();
  }

  const describe = (p: Promo) =>
    p.kind === "percent" ? `${p.value}%${p.max_discount ? t(" (بحد أقصى {max_discount})", { max_discount: money(p.max_discount) }) : ""}` : money(p.value);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t("أكواد الخصم")}</h1>
          <div className="muted small">{t("خصم الكود بيتخصم من نصيب {brand} بس، والممرض بياخد مبلغه كامل.")}</div>
        </div>
      </div>
      {msg && <div className={"alert alert-" + msg.kind} style={{ marginBottom: 12 }}>{msg.text}</div>}

      <form className="card card-pad stack" style={{ marginBottom: 16 }} onSubmit={add}>
        <h2>{t("كود جديد")}</h2>
        <div className="grid-3">
          <div className="field"><label>{t("الكود")}</label>
            <input className="input ltr" style={{ display: "block" }} required pattern="[A-Za-z0-9]{3,20}" title={t("حروف إنجليزي وأرقام")}
              value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="MADINATY10" /></div>
          <div className="field"><label>{t("النوع##type")}</label>
            <select className="select" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
              <option value="percent">{t("نسبة %")}</option><option value="amount">{t("مبلغ ثابت (جنيه)")}</option>
            </select></div>
          <div className="field"><label>{f.kind === "percent" ? t("النسبة %") : t("المبلغ")}</label>
            <input className="input" type="number" min={1} max={f.kind === "percent" ? 50 : 1000} required value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></div>
        </div>
        <div className="grid-3">
          {f.kind === "percent" && (
            <div className="field"><label>{t("أقصى خصم (جنيه، اختياري)")}</label>
              <input className="input" type="number" min={1} value={f.max} onChange={(e) => setF({ ...f, max: e.target.value })} /></div>
          )}
          <div className="field"><label>{t("آخر يوم (اختياري)")}</label>
            <input className="input" type="date" value={f.ends} onChange={(e) => setF({ ...f, ends: e.target.value })} /></div>
          <div className="field"><label>{t("عدد مرات الاستخدام (اختياري)")}</label>
            <input className="input" type="number" min={1} value={f.uses} onChange={(e) => setF({ ...f, uses: e.target.value })} /></div>
        </div>
        <div className="field"><label>{t("ملاحظة")}</label>
          <input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder={t("مثلاً: عرض افتتاح مدينتي")} /></div>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button className="btn btn-primary" disabled={busy}>{t("اعمل الكود")}</button>
        </div>
      </form>

      <div className="card" style={{ overflowX: "auto" }}>
        <table className="table">
          <thead><tr><th>{t("الكود")}</th><th>{t("الخصم")}</th><th>{t("اتستخدم")}</th><th>{t("لحد")}</th><th>{t("ملاحظة")}</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={6} className="empty">{t("لسه مفيش أكواد")}</td></tr>}
            {rows.map((p) => (
              <tr key={p.code} style={{ opacity: p.active ? 1 : 0.55 }}>
                <td><b className="ltr">{p.code}</b>{!p.active && <span className="chip" style={{ marginInlineStart: 6 }}>{t("موقوف")}</span>}</td>
                <td>{describe(p)}</td>
                <td>{p.used_count}{p.max_uses ? ` / ${p.max_uses}` : ""}</td>
                <td>{p.ends_on || t("مفتوح")}</td>
                <td className="muted">{p.note || "—"}</td>
                <td><button className="btn btn-ghost btn-sm" onClick={() => toggle(p)}>{p.active ? t("إيقاف") : t("تفعيل")}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
