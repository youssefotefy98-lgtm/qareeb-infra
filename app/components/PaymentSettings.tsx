"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { useT } from "@/components/I18n";

type Svc = { id: number; name_ar: string; kind: string };
const KEYS = ["payment_required", "deposit_default", "deposit_by_service", "trip_fee", "card_on", "pay_instapay", "pay_wallet", "pay_account_name"] as const;

/** Prices page: how customers pay, and what is due before the nurse moves */
export default function PaymentSettings() {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [cfg, setCfg] = useState<Record<string, string>>({});
  const [svcs, setSvcs] = useState<Svc[]>([]);
  const [dep, setDep] = useState<Record<number, string>>({});
  const [bySvc, setBySvc] = useState<Record<string, number>>({});
  const [ready, setReady] = useState(false);
  useEffect(() => { fetch("/api/admin/card").then((r) => r.json()).then((j) => setReady(!!j.ready)).catch(() => {}); }, []);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);

  const load = useCallback(async () => {
    const [s, v] = await Promise.all([
      supabase.from("settings").select("key, value").in("key", KEYS as unknown as string[]),
      supabase.from("services").select("id, name_ar, kind").eq("active", true).order("kind").order("id"),
    ]);
    const m: Record<string, string> = {};
    let by: Record<string, number> = {};
    for (const row of (s.data as { key: string; value: unknown }[]) || []) {
      if (row.key === "deposit_by_service") by = (row.value as Record<string, number>) || {}; else m[row.key] = String(row.value ?? "");
    }
    setBySvc(by);
    setCfg(m);
    const list = (v.data as Svc[]) || [];
    setSvcs(list);
    setDep(Object.fromEntries(list.map((x) => [x.id, by[x.id] == null ? "" : String(Number(by[x.id]))])));
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  const card = cfg.card_on === "true";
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
      { key: "trip_fee", value: Math.max(0, Number(cfg.trip_fee || 0)) },
    ];
    const { error } = await supabase.from("settings").upsert(rows);
    setMsg(error ? { kind: "danger", text: errorText(error) } : { kind: "success", text: t("اتحفظ. البيانات دي بتظهر للعميل في لينك المتابعة والواتساب والبوت.") });
    if (!error) load();
  }
  async function saveDeposit(s: Svc) {
    const v = dep[s.id];
    const next = { ...bySvc }; if (v === "") delete next[s.id]; else next[s.id] = Math.max(0, Number(v));
    const { error } = await supabase.from("settings").upsert({ key: "deposit_by_service", value: next });
    setMsg(error ? { kind: "danger", text: errorText(error) } : { kind: "success", text: t("دفعة {name_ar} اتحفظت للطلبات الجديدة.", { name_ar: t(s.name_ar) }) });
    if (!error) load();
  }

  return (
    <div className="card card-pad stack" style={{ marginTop: 12 }}>
      <div className="row-between">
        <b>{t("الدفع قبل الخدمة")}</b>
        <button className={"btn btn-sm" + (required ? " btn-primary" : "")}
          onClick={() => put("payment_required", !required, !required ? t("الدفع المقدم بقى مطلوب قبل ما الممرض يتحرك.") : t("الدفع المقدم اتقفل: تقدر تأكد الحركة من غير دفع."))}>
          {required ? t("الدفع المقدم مطلوب ✓") : t("الدفع المقدم مقفول")}
        </button>
      </div>
      <div className="small muted">{card ? t("العميل بيدفع بالفيزا من لينك المتابعة، والدفع بيتأكد لوحده.") : t("العميل بيحوّل ل{brand}، وانتوا بتأكدوا التحويل من صفحة الطلبات. الحركة مش بتتأكد غير بعد دفعة التأكيد. الباقي بيتطلب على واتساب بعد الزيارة، ولو العميل دفع للممرض كاش بيتخصم من مستحقاته.")}</div>
      <div className="row-between">
        <div><b className="small">{t("الدفع بالفيزا")}</b><div className="small muted">{card ? t("شغال: العميل بيدفع بالفيزا، المقدم والباقي. ولو حد احتاج يدفع كاش، بيتسجل من صفحة الطلب أو من تطبيق الممرض.") : ready ? t("حساب شركة الدفع متوصل. لما تشغّله، العميل هيدفع المقدم والباقي بالفيزا بدل التحويل، والكاش هيفضل متاح للي محتاجه.") : t("مقفول لحد ما يبقى فيه حساب عند شركة دفع ويتوصل بالسيستم.")}</div></div>
        <button className={"btn btn-sm" + (card ? " btn-primary" : "")} disabled={!card && !ready}
          onClick={() => put("card_on", !card, !card ? t("الفيزا اشتغلت.") : t("الفيزا اتقفلت، ورجعنا للتحويل."))}>{card ? t("الفيزا شغالة ✓") : t("شغّل الفيزا")}</button>
      </div>
      <div className="grid-2">
        <div className="field"><label>{t("إنستاباي (العنوان)")}</label>
          <input className="input ltr" style={{ display: "block" }} placeholder="qareeb@instapay" value={cfg.pay_instapay || ""} onChange={(e) => setCfg({ ...cfg, pay_instapay: e.target.value })} /></div>
        <div className="field"><label>{t("رقم المحفظة")}</label>
          <input className="input ltr" style={{ display: "block" }} inputMode="tel" placeholder="01xxxxxxxxx" value={cfg.pay_wallet || ""} onChange={(e) => setCfg({ ...cfg, pay_wallet: e.target.value })} /></div>
        <div className="field"><label>{t("الاسم اللي بيظهر في التحويل")}</label>
          <input className="input" value={cfg.pay_account_name || ""} onChange={(e) => setCfg({ ...cfg, pay_account_name: e.target.value })} /></div>
        <div className="field"><label>{t("دفعة تأكيد الزيارة السريعة (ج)")}</label>
          <input className="input" type="number" min={0} step={10} value={cfg.deposit_default || ""} onChange={(e) => setCfg({ ...cfg, deposit_default: e.target.value })} /></div>
        <div className="field"><label>{t("رسوم المشوار لو العميل لغى بعد ما الممرض اتحرك (ج)")}</label>
          <input className="input" type="number" min={0} step={10} value={cfg.trip_fee || ""} onChange={(e) => setCfg({ ...cfg, trip_fee: e.target.value })} /></div>
      </div>
      <button className="btn" style={{ alignSelf: "flex-start" }} onClick={saveDest}>{t("حفظ بيانات الدفع")}</button>
      {!card && !cfg.pay_instapay && !cfg.pay_wallet && <div className="alert alert-warning small">{t("لسه مفيش إنستاباي ولا محفظة، فالعميل مش هيعرف يحوّل على فين. حط واحد منهم على الأقل.")}</div>}

      <details>
        <summary className="small" style={{ cursor: "pointer", color: "var(--brand)", fontWeight: 600 }}>{t("دفعة مختلفة لخدمة معينة")}</summary>
        <div className="small muted" style={{ margin: "8px 0" }}>{t("فاضي = الافتراضي: الزيارات السريعة بالدفعة اللي فوق، والشيفتات والرعاية بتتدفع كاملة مقدماً. الدفعة عمرها ما بتزيد عن سعر الطلب.")}</div>
        {svcs.map((s) => (
          <div key={s.id} className="row-between" style={{ padding: "6px 0", borderBottom: "1px solid var(--border)" }}>
            <span className="small">{t(s.name_ar)}</span>
            <div className="row" style={{ flexWrap: "nowrap", gap: 6 }}>
              <input className="input" style={{ width: 100, minHeight: 34 }} type="number" min={0} step={10} aria-label={t("دفعة {name_ar}", { name_ar: t(s.name_ar) })}
                placeholder={s.kind === "quick" ? (cfg.deposit_default || "100") : t("كامل")} value={dep[s.id] ?? ""} onChange={(e) => setDep({ ...dep, [s.id]: e.target.value })} />
              {(dep[s.id] ?? "") !== (bySvc[s.id] == null ? "" : String(Number(bySvc[s.id]))) &&
                <button className="btn btn-sm btn-primary" onClick={() => saveDeposit(s)}>{t("حفظ")}</button>}
            </div>
          </div>
        ))}
      </details>
      {msg && <div className={"alert alert-" + msg.kind}>{msg.text}</div>}
    </div>
  );
}
