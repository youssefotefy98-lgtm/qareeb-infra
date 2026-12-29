"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { EXTRAS } from "@/lib/case";
import { numberFrom } from "@/lib/numbers";
import { useT } from "@/components/I18n";

const KEYS = ["help", "wheelchair", "bed", "heavy", "dementia"];

/** Prices page: the final price without management, and what the patient's answers add to a shift */
export default function AutoPricing() {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [on, setOn] = useState<boolean | null>(null);
  const [v, setV] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);

  useEffect(() => {
    supabase.from("settings").select("key, value").in("key", ["price_review_required", "case_pricing"]).then(({ data }: { data: { key: string; value: unknown }[] | null }) => {
      for (const row of data || []) {
        if (row.key === "price_review_required") setOn(String(row.value) === "false");
        else setV(Object.fromEntries(Object.entries((row.value || {}) as Record<string, unknown>).map(([k, x]) => [k, String(x)])));
      }
    });
  }, [supabase]);

  async function put(key: string, value: unknown, ok: string) {
    const { error } = await supabase.from("settings").upsert({ key, value });
    setMsg(error ? { kind: "danger", text: errorText(error) } : { kind: "success", text: ok });
    return !error;
  }
  async function flip() {
    if (await put("price_review_required", on, on ? t("التسعير الأوتوماتيك اتقفل. أي طلب جديد هيستنى السعر منك.") : t("التسعير الأوتوماتيك شغال. السعر النهائي هيوصل للعميل من غير تدخل."))) setOn(!on);
  }
  async function save() {
    const n = Object.fromEntries([...KEYS, "heavy_kg"].map((k) => [k, numberFrom(v[k] || "0")]));
    if (KEYS.some((k) => n[k] === null || !Number.isInteger(n[k]) || n[k]! < 0 || n[k]! > 100)) return setMsg({ kind: "danger", text: t("الزيادة لازم تبقى رقم صحيح من 0 لـ100.") });
    if (n.heavy_kg === null || !Number.isInteger(n.heavy_kg) || n.heavy_kg < 40 || n.heavy_kg > 350) return setMsg({ kind: "danger", text: t("الوزن لازم يبقى بين 40 و350 كجم.") });
    await put("case_pricing", n, t("الزيادات اتحفظت، وهتتحسب على الطلبات الجديدة."));
  }
  const input = (k: string, label: string) => <input className="input ltr" style={{ width: 80, minHeight: 38 }} inputMode="numeric" aria-label={label} value={v[k] ?? ""} onChange={(e) => setV({ ...v, [k]: e.target.value })} />;

  return (
    <div className="card card-pad stack" style={{ marginTop: 12 }}>
      <div className="row-between"><b>{t("التسعير الأوتوماتيك")}</b>{on !== null && <span className={"chip " + (on ? "chip-success" : "")}>{on ? t("شغال") : t("مقفول")}</span>}</div>
      <div className="small muted">{t("الزيارة السريعة والرعاية المركزة سعرهم من الجدول اللي فوق. الشيفت بيتحسب بعد ما العميل يأكد بيانات المريض، بالزيادات دي. تأكيد مقدم الخدمة بيفضل من عندك.")}</div>
      <table className="table" style={{ maxWidth: 460 }}>
        <thead><tr><th>{t("حالة المريض في الشيفت")}</th><th>{t("الزيادة %")}</th></tr></thead>
        <tbody>
          {KEYS.map((k) => <tr key={k}><td>{all(EXTRAS)[k]}{k === "heavy" && <div className="row small muted" style={{ flexWrap: "nowrap" }}>{t("من وزن (كجم)")}{input("heavy_kg", t("من وزن (كجم)"))}</div>}</td><td>{input(k, all(EXTRAS)[k])}</td></tr>)}
        </tbody>
      </table>
      <div className="row">
        <button className="btn btn-primary" onClick={save}>{t("احفظ الزيادات")}</button>
        {on !== null && <button className="btn" onClick={flip}>{on ? t("اقفل التسعير الأوتوماتيك") : t("شغّل التسعير الأوتوماتيك")}</button>}
      </div>
      {msg && <div className={"alert alert-" + msg.kind} role="status">{msg.text}</div>}
    </div>
  );
}
