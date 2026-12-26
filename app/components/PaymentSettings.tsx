"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { useT } from "@/components/I18n";

type Svc = { id: number; name_ar: string; kind: string; deposit_amount: number | null; active: boolean };
const KEYS = ["payment_required", "deposit_default", "pay_instapay", "pay_wallet", "pay_account_name"] as const;

/** Prices page: how customers pay, and the deposit needed before the nurse moves */
export default function PaymentSettings() {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [cfg, setCfg] = useState<Record<string, string>>({});
  const [svcs, setSvcs] = useState<Svc[]>([]);
  const [dep, setDep] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);

  const load = useCallback(async () => {
    const [s, v] = await Promise.all([
      supabase.from("settings").select("key, value").in("key", KEYS as unknown as string[]),
      supabase.from("services").select("id, name_ar, kind, deposit_amount, active").eq("active", true).order("kind").order("id"),
    ]);
    const m: Record<string, string> = {};
    for (const row of (s.data as { key: string; value: unknown }[]) || []) m[row.key] = String(row.value ?? "");
    setCfg(m);
    const list = (v.data as Svc[]) || [];
    setSvcs(list);
    setDep(Object.fromEntries(list.map((x) => [x.id, x.deposit_amount === null ? "" : String(Number(x.deposit_amount))])));
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  const required = cfg.payment_required !== "false";

  async function put(key: string, value: unknown, ok: string) {
    const { error } = await supabase.from("settings").upsert({ key, value });
    setMsg(error ? { kind: "danger", text: errorText(error) } : { kind: "success", text: ok });
    if (!error) load();
  }
  async function saveDest() {
    const wallet = (cfg.pay_wallet || "").replace(/[^0-9]/g, "");
    if (wallet && !/^01[0125][0-9]{8}$/.test(wallet)) { setMsg({ kind: "danger", text: t("رقم المحفظة مش صحيح") }); return; }
    const rows = [
      { key: "pay_instapay", value: (cfg.pay_instapay || "").trim() },
      { key: "pay_wallet", value: wallet },
      { key: "pay_account_name", value: (cfg.pay_account_name || "").trim() },
      { key: "deposit_default", value: Math.max(0, Number(cfg.deposit_default || 0)) },
    ];
    const { error } = await supabase.from("settings").upsert(rows);
    setMsg(error ? { kind: "danger", text: errorText(error) } : { kind: "success", text: t("اتحفظ. البيانات دي بتظهر للعميل في لينك المتابعة والواتساب والبوت.") });
    if (!error) load();
  }
  async function saveDeposit(s: Svc) {
    const v = dep[s.id];
    const { error } = await supabase.from("services").update({ deposit_amount: v === "" ? null : Math.max(0, Number(v)) }).eq("id", s.id);
    setMsg(error ? { kind: "danger", text: errorText(error) } : { kind: "success", text: t("عربون {name_ar} اتحفظ للطلبات الجديدة.", { name_ar: t(s.name_ar) }) });
    if (!error) load();
  }

  return (
    <div className="card card-pad stack" style={{ marginTop: 12 }}>
      <div className="row-between">
        <b>{t("الدفع والعربون")}</b>
        <button className={"btn btn-sm" + (required ? " btn-primary" : "")}
          onClick={() => put("payment_required", !required, !required ? t("العربون بقى مطلوب قبل ما الممرض يتحرك.") : t("العربون اتقفل: تقدر تأكد الحركة من غير دفع."))}>
          {required ? t("العربون مطلوب ✓") : t("العربون مقفول")}
        </button>
      </div>
      <div className="small muted">{t("العميل بيحوّل ل{brand}، وانتوا بتأكدوا التحويل من صفحة الطلبات. الحركة مش بتتأكد غير بعد العربون. الباقي بيتطلب على واتساب بعد الزيارة، ولو العميل دفع للممرض كاش بيتخصم من مستحقاته.")}</div>
      <div className="grid-2">
        <div className="field"><label>{t("إنستاباي (العنوان)")}</label>
          <input className="input ltr" style={{ display: "block" }} placeholder="qareeb@instapay" value={cfg.pay_instapay || ""} onChange={(e) => setCfg({ ...cfg, pay_instapay: e.target.value })} /></div>
        <div className="field"><label>{t("رقم المحفظة")}</label>
          <input className="input ltr" style={{ display: "block" }} inputMode="tel" placeholder="01xxxxxxxxx" value={cfg.pay_wallet || ""} onChange={(e) => setCfg({ ...cfg, pay_wallet: e.target.value })} /></div>
        <div className="field"><label>{t("الاسم اللي بيظهر في التحويل")}</label>
          <input className="input" value={cfg.pay_account_name || ""} onChange={(e) => setCfg({ ...cfg, pay_account_name: e.target.value })} /></div>
        <div className="field"><label>{t("العربون للزيارات السريعة (ج)")}</label>
          <input className="input" type="number" min={0} step={10} value={cfg.deposit_default || ""} onChange={(e) => setCfg({ ...cfg, deposit_default: e.target.value })} /></div>
      </div>
      <button className="btn" style={{ alignSelf: "flex-start" }} onClick={saveDest}>{t("حفظ بيانات الدفع")}</button>
      {!cfg.pay_instapay && !cfg.pay_wallet && <div className="alert alert-warning small">{t("لسه مفيش إنستاباي ولا محفظة، فالعميل مش هيعرف يحوّل على فين. حط واحد منهم على الأقل.")}</div>}

      <details>
        <summary className="small" style={{ cursor: "pointer", color: "var(--brand)", fontWeight: 600 }}>{t("عربون مختلف لخدمة معينة")}</summary>
        <div className="small muted" style={{ margin: "8px 0" }}>{t("فاضي = الافتراضي: الزيارات السريعة بالعربون اللي فوق، والشيفتات والرعاية بتتدفع كاملة مقدماً. العربون عمره ما بيزيد عن سعر الطلب.")}</div>
        {svcs.map((s) => (
          <div key={s.id} className="row-between" style={{ padding: "6px 0", borderBottom: "1px solid var(--border)" }}>
            <span className="small">{t(s.name_ar)}</span>
            <div className="row" style={{ flexWrap: "nowrap", gap: 6 }}>
              <input className="input" style={{ width: 100, minHeight: 34 }} type="number" min={0} step={10} aria-label={t("عربون {name_ar}", { name_ar: t(s.name_ar) })}
                placeholder={s.kind === "quick" ? (cfg.deposit_default || "100") : t("كامل")} value={dep[s.id] ?? ""} onChange={(e) => setDep({ ...dep, [s.id]: e.target.value })} />
              {(dep[s.id] ?? "") !== (s.deposit_amount === null ? "" : String(Number(s.deposit_amount))) &&
                <button className="btn btn-sm btn-primary" onClick={() => saveDeposit(s)}>{t("حفظ")}</button>}
            </div>
          </div>
        ))}
      </details>
      {msg && <div className={"alert alert-" + msg.kind}>{msg.text}</div>}
    </div>
  );
}
