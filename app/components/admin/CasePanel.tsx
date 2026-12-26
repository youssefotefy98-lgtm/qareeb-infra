"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { ago } from "@/lib/admin";
import { CONDITIONS, GENDER_WISH, MOBILITY, TRAITS, labels, type CaseData } from "@/lib/case";

type AdminCase = Omit<CaseData, "open" | "reports"> & { filled: boolean; from_code: number | null; report_paths: string[]; id_checked_by: string | null; id_checked_at: string | null };

function useCase(requestId: string, stamp: string) {
  const supabase = supabaseBrowser();
  const [c, setC] = useState<AdminCase | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_case", { p_request: requestId });
    setError(error ? errorText(error) : ""); if (data) setC(data as AdminCase);
  }, [supabase, requestId]);
  useEffect(() => { load(); }, [load, stamp]);
  return { c, error, setError, load, supabase };
}

/** The patient's file, and the customer's ID */
export default function CasePanel({ requestId, stamp }: { requestId: string; stamp: string }) {
  const { c, error, setError, load, supabase } = useCase(requestId, stamp);
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  if (!c) return error ? <div className="alert alert-danger">{error}</div> : null;
  const ill = labels(c.conditions, CONDITIONS);

  async function openReport(path: string) {
    const tab = window.open("", "_blank");         // opened now: phones block a window that opens after waiting
    const { data, error } = await supabase.storage.from("case-files").createSignedUrl(path, 600);
    if (error || !data) { tab?.close(); setError("الملف مافتحش، جرّب تاني"); return; }
    if (tab) { tab.opener = null; tab.location.href = data.signedUrl; }
  }
  async function idAction(action: "open" | "check" | "remove") {
    if (action === "remove" && !confirm("تمسح صورة البطاقة نهائي؟ لو الطلب لسه محتاجها، هتتطلب من العميل تاني.")) return;
    setBusy(true); setError("");
    const r = await fetch("/api/admin/customer-id", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: requestId, action }) }).catch(() => null);
    const b = await r?.json().catch(() => null);
    setBusy(false);
    if (!r?.ok) setError(b?.error || "مفيش اتصال بالسيرفر، اتأكد من النت وجرّب تاني");
    else setPhoto(action === "open" ? b.url : null);
    if (action !== "open") load();
  }

  return (
    <section className="case-admin" aria-label="ملف المريض">
      <h3 className="section-title" style={{ margin: 0 }}>ملف المريض</h3>
      {error && <div className="alert alert-danger">{error}</div>}
      {!c.filled && <div className="muted small">الأسرة لسه ماكتبتش التاريخ المرضي. تقدر تكتبه معاهم من صفحة المتابعة.</div>}
      {c.from_code && <div className="muted small">من طلب سابق لنفس المريض، رقم #{c.from_code}.</div>}
      {c.filled && <dl className="kv">
        <dt>أمراض</dt><dd>{ill.length ? ill.join("، ") : "مااختارش حاجة"}{c.history && <div>{c.history}</div>}</dd>
        <dt>عمليات</dt><dd>{c.surgeries === null ? "ماجاوبش" : c.surgeries ? c.surgeries_note || "نعم، من غير تفاصيل" : "لا"}</dd>
        {c.shift && <><dt>الحركة</dt><dd>{c.mobility ? MOBILITY[c.mobility] : "ماجاوبش"}</dd></>}
        {c.weight_kg && <><dt>الوزن</dt><dd>{c.weight_kg} كيلو</dd></>}
        {(c.shift || c.report_paths.length > 0) && <><dt>تقارير</dt><dd className="row">{c.report_paths.length ? c.report_paths.map((p, i) => <button key={p} className="btn btn-sm" onClick={() => openReport(p)}>تقرير {i + 1}</button>) : "مفيش"}</dd></>}
      </dl>}
      {(c.id_wanted || c.id_state !== "missing") && (
        <div className="case-id">
          <div className="row-between"><b>بطاقة العميل</b>
            <span className={"chip " + (c.id_state === "checked" ? "chip-success" : "chip-warning")}>{c.id_state === "checked" ? "اتراجعت" : c.id_state === "sent" ? "محتاجة مراجعة" : "لسه ماتبعتتش"}</span></div>
          {c.id_state === "checked" && c.id_checked_at && <div className="muted small">راجعها {c.id_checked_by || "حد من الإدارة"} {ago(c.id_checked_at)}</div>}
          {photo && <img src={photo} alt="صورة بطاقة العميل" />}
          {c.id_state !== "missing" && <div className="row">
            {photo ? <button className="btn btn-sm" onClick={() => setPhoto(null)}>اخفي الصورة</button> : <button className="btn btn-sm" disabled={busy} onClick={() => idAction("open")}>افتح الصورة</button>}
            {c.id_state === "sent" && <button className="btn btn-sm btn-primary" disabled={busy || !photo} onClick={() => idAction("check")}>مطابقة للعميل</button>}
            <button className="btn btn-sm" disabled={busy} onClick={() => idAction("remove")}>امسح الصورة</button>
          </div>}
          <div className="muted small">كل مرة الصورة بتتفتح بتتسجل باسم اللي فتحها.</div>
        </div>
      )}
    </section>
  );
}

/** Beside the list of nurses: what the family asked for */
export function CaseWishes({ requestId, stamp }: { requestId: string; stamp: string }) {
  const { c } = useCase(requestId, stamp);
  const w = c?.wishes || {}, traits = labels(w.traits, TRAITS);
  if (!w.gender && !traits.length && !w.note) return null;
  return (
    <section className="alert alert-info">
      <b>اللي الأسرة عايزاه في مقدم الخدمة</b>
      <div>{[w.gender && GENDER_WISH[w.gender], ...traits].filter(Boolean).join("، ")}</div>
      {w.note && <div>{w.note}</div>}
    </section>
  );
}
