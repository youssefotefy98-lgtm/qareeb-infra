"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { LIMITS, numberFrom } from "@/lib/numbers";

type Limits = Record<string, string>;
const ROWS: { label: string; min?: string; max?: string }[] = [
  { label: "الضغط، الرقم الكبير", min: "sys_min", max: "sys_max" }, { label: "الضغط، الرقم الصغير", min: "dia_min", max: "dia_max" },
  { label: "السكر", min: "sugar_min", max: "sugar_max" }, { label: "النبض", min: "pulse_min", max: "pulse_max" },
  { label: "الحرارة", min: "temp_min", max: "temp_max" }, { label: "الأكسجين %", min: "spo2_min" },
];
const FIELDS = ROWS.flatMap((r) => [r.min, r.max]).filter(Boolean) as string[];

/** Prices page: the limits a doctor approved for the reading alert, and the Google review link */
export default function CareSettings() {
  const supabase = supabaseBrowser();
  const [l, setL] = useState<Limits>({});
  const [on, setOn] = useState(false);
  const [url, setUrl] = useState("");
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);

  useEffect(() => {
    supabase.from("settings").select("key, value").in("key", ["vital_limits", "google_review_url"]).then(({ data }: { data: { key: string; value: unknown }[] | null }) => {
      for (const row of data || []) {
        if (row.key === "google_review_url") setUrl(String(row.value ?? ""));
        else {
          const v = Object.fromEntries(Object.entries((row.value || {}) as Record<string, unknown>).map(([k, x]) => [k, String(x)]));
          setL(v); setOn(!!v.approved_by);
        }
      }
    });
  }, [supabase]);

  async function put(key: string, value: unknown, ok: string) {
    const { error } = await supabase.from("settings").upsert({ key, value });
    setMsg(error ? { kind: "danger", text: errorText(error) } : { kind: "success", text: ok });
    return !error;
  }
  async function saveLimits() {
    const nums = FIELDS.filter((k) => (l[k] || "").trim() !== "");
    const bad = (text: string) => setMsg({ kind: "danger", text });
    if (!nums.length) return bad("اكتب حد واحد على الأقل، زي ما الدكتور كتبه.");
    const n = Object.fromEntries(nums.map((k) => [k, numberFrom(l[k])]));
    if (nums.some((k) => n[k] === null)) return bad("الحدود لازم تبقى أرقام.");
    // a limit outside what the nurse can type would never alert
    for (const r of ROWS) for (const k of [r.min, r.max]) {
      if (!k || n[k] == null) continue;
      const [lo, hi] = LIMITS[k.slice(0, -4) as keyof typeof LIMITS];
      if (n[k]! < lo || n[k]! > hi) return bad(`${r.label}: الحد لازم يبقى بين ${lo} و${hi}.`);
    }
    const crossed = ROWS.find((r) => r.min && r.max && n[r.min] != null && n[r.max] != null && n[r.min]! >= n[r.max]!);
    if (crossed) return bad(`${crossed.label}: "أقل من" لازم يبقى أصغر من "أعلى من".`);
    const by = (l.approved_by || "").trim();
    if (by.length < 3) return bad("اكتب اسم الدكتور اللي اعتمد الحدود. من غيره التنبيه بيفضل مقفول.");
    const value = { ...n, approved_by: by, approved_on: new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" }) };
    if (await put("vital_limits", value, `التنبيه شغال بالحدود اللي اعتمدها ${by}.`)) { setOn(true); setL((x) => ({ ...x, approved_on: value.approved_on })); }
  }
  async function stop() {
    if (await put("vital_limits", {}, "التنبيه اتقفل والحدود اتمسحت.")) { setOn(false); setL({}); }
  }
  async function saveUrl() {
    const v = url.trim();
    if (v && !/^https:\/\/([a-z0-9-]+\.)*(google\.[a-z.]+|g\.page|goo\.gl|g\.co)\//i.test(v)) { setMsg({ kind: "danger", text: "اللينك لازم يكون لينك تقييم من جوجل ويبدأ بـ https" }); return; }
    await put("google_review_url", v, v ? "اتحفظ. زرار جوجل هيظهر لكل عميل بعد ما يقيّم الزيارة." : "اتشال، وزرار جوجل مش هيظهر.");
  }
  const input = (k?: string, label?: string) => (k
    ? <input className="input ltr" style={{ width: 90, minHeight: 38 }} inputMode="decimal" aria-label={label} value={l[k] || ""} onChange={(e) => setL({ ...l, [k]: e.target.value })} />
    : <span className="muted">—</span>);

  return (
    <>
      <div className="card card-pad stack" style={{ marginTop: 12 }}>
        <div className="row-between"><b>تنبيه القراءات الخارجة عن الحدود</b><span className={"chip " + (on ? "chip-success" : "")}>{on ? `شغال، اعتمده ${l.approved_by}${l.approved_on ? ` يوم ${l.approved_on}` : ""}` : "مقفول"}</span></div>
        <div className="small muted">لو الممرض سجّل قراءة برّه الحدود، بيوصلكم واتساب وبتظهر في "محتاج منك دلوقتي". الحدود لازم دكتور يحددها، وأي خانة تسيبها فاضية مالهاش تنبيه.</div>
        <table className="table" style={{ maxWidth: 460 }}>
          <thead><tr><th>القياس</th><th>أقل من</th><th>أعلى من</th></tr></thead>
          <tbody>{ROWS.map((r) => <tr key={r.label}><td>{r.label}</td><td>{input(r.min, `${r.label} أقل من`)}</td><td>{input(r.max, `${r.label} أعلى من`)}</td></tr>)}</tbody>
        </table>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div className="field" style={{ width: 260 }}><label htmlFor="limits-by">الدكتور اللي اعتمد الحدود</label>
            <input id="limits-by" className="input" value={l.approved_by || ""} onChange={(e) => setL({ ...l, approved_by: e.target.value })} /></div>
          <button className="btn" onClick={saveLimits}>{on ? "احفظ التعديل" : "احفظ وشغّل التنبيه"}</button>
          {on && <button className="btn btn-ghost" onClick={stop}>اقفل التنبيه</button>}
        </div>
        <div className="divider" style={{ margin: 0 }} />
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div className="field" style={{ flex: "1 1 260px" }}><label htmlFor="review-url">لينك تقييم قريب على جوجل</label>
            <input id="review-url" className="input ltr" style={{ display: "block" }} placeholder="https://g.page/r/..." value={url} onChange={(e) => setUrl(e.target.value)} /></div>
          <button className="btn" onClick={saveUrl}>حفظ اللينك</button>
        </div>
        <div className="small muted">بيظهر لكل اللي قيّموا، مهما كان تقييمهم، لأن جوجل بيمنع إنك تطلب التقييم من المبسوطين بس.</div>
        {msg && <div className={"alert alert-" + msg.kind} role="status">{msg.text}</div>}
      </div>
    </>
  );
}
