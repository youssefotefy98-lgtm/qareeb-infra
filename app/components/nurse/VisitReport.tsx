"use client";

import { useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";

const VITALS: { key: string; label: string; placeholder: string; mode: "text" | "decimal" }[] = [
  { key: "bp", label: "الضغط", placeholder: "120/80", mode: "text" },
  { key: "pulse", label: "النبض", placeholder: "80", mode: "decimal" },
  { key: "temp", label: "الحرارة", placeholder: "37", mode: "decimal" },
  { key: "sugar", label: "السكر", placeholder: "140", mode: "decimal" },
  { key: "spo2", label: "الأكسجين %", placeholder: "97", mode: "decimal" },
];

export default function VisitReport({ visitId, isShift, onDone, onCancel }: {
  visitId: string; isShift: boolean; onDone: () => void; onCancel: () => void;
}) {
  const supabase = supabaseBrowser();
  const [vitals, setVitals] = useState<Record<string, string>>({});
  const [meds, setMeds] = useState("");
  const [notes, setNotes] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [condition, setCondition] = useState("stable");
  const [nextTodo, setNextTodo] = useState("");
  const [supplies, setSupplies] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // what is typed stays on this phone until the report is saved: opening the camera or a call can close the page
  const key = `qareeb-report-${visitId}`;
  const restored = useRef(false);
  useEffect(() => {
    try {
      const d = JSON.parse(localStorage.getItem(key) || "null");
      if (d) { setVitals(d.vitals || {}); setMeds(d.meds || ""); setNotes(d.notes || ""); setCondition(d.condition || "stable"); setNextTodo(d.nextTodo || ""); setSupplies(d.supplies || ""); }
    } catch { /* storage off or unreadable: start empty */ }
  }, [key]);
  useEffect(() => {
    if (!restored.current) { restored.current = true; return; }   // the first run would write the empty form over the draft
    try { localStorage.setItem(key, JSON.stringify({ vitals, meds, notes, condition, nextTodo, supplies })); } catch { /* storage off */ }
  }, [key, vitals, meds, notes, condition, nextTodo, supplies]);

  async function submit() {
    if (!notes.trim() && Object.values(vitals).every((v) => !v)) { setError("اكتب ملاحظة أو قياس واحد على الأقل"); return; }
    if (isShift && !nextTodo.trim()) { setError("اكتب المطلوب من الممرض اللي بعدك"); return; }
    setBusy(true); setError("");
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const paths: string[] = [];
      for (const f of photos) {
        const path = `${user?.id}/${visitId}-report-${Date.now()}-${paths.length}.jpg`;
        const { error } = await supabase.storage.from("visit-photos").upload(path, f, { contentType: f.type || "image/jpeg" });
        if (error) throw error;
        paths.push(path);
      }
      const v: Record<string, string | number> = {};
      for (const [k, val] of Object.entries(vitals)) if (val.trim()) v[k] = k === "bp" ? val.trim() : Number(val);
      const medications = meds.split("\n").map((m) => m.trim()).filter(Boolean).map((name) => ({ name, given: true }));
      const r = await supabase.rpc("submit_visit_report", { p_visit: visitId, p_vitals: v, p_medications: medications, p_notes: notes || null, p_photos: paths });
      if (r.error) throw r.error;
      if (isShift) {
        const h = await supabase.rpc("submit_handover", {
          p_visit: visitId, p_condition: condition, p_next_todo: nextTodo, p_summary: notes || null,
          p_supplies_low: supplies.split(/[,،\n]/).map((s) => s.trim()).filter(Boolean),
        });
        if (h.error) throw h.error;
      }
      const c = await supabase.rpc("complete_visit", { p_visit: visitId });
      if (c.error) throw c.error;
      try { localStorage.removeItem(key); } catch { /* storage off */ }
      onDone();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  return (
    <div className="backdrop" onClick={onCancel}>
      <div className="card card-pad modal stack" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520 }}>
        <div className="row-between"><h2>تقرير الزيارة</h2><button className="btn btn-ghost btn-sm" onClick={onCancel}>إغلاق</button></div>
        {error && <div className="alert alert-danger">{error}</div>}
        <h3 className="section-title">القياسات</h3>
        <div className="grid-3">
          {VITALS.map((x) => (
            <div key={x.key} className="field">
              <label>{x.label}</label>
              <input className="input ltr" style={{ display: "block" }} inputMode={x.mode} placeholder={x.placeholder}
                value={vitals[x.key] || ""} onChange={(e) => setVitals({ ...vitals, [x.key]: e.target.value })} />
            </div>
          ))}
        </div>
        <div className="field"><label>الأدوية والمحاليل اللي اتدت (كل واحد في سطر)</label>
          <textarea className="textarea" value={meds} onChange={(e) => setMeds(e.target.value)} placeholder={"محلول ملح 500 مل\nسيفترياكسون 1 جم"} /></div>
        <div className="field"><label>ملاحظاتك عن الحالة</label>
          <textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="حالة المريض، أي حاجة لازم الإدارة أو الأهل يعرفوها" /></div>
        <div className="field"><label>صور (جرح، روشتة، ... اختياري)</label>
          <input type="file" accept="image/*" multiple capture="environment" onChange={(e) => setPhotos(Array.from(e.target.files || []).slice(0, 4))} />
          {photos.length > 0 && <span className="small muted">{photos.length} صورة</span>}
        </div>
        {isShift && (
          <>
            <h3 className="section-title">تسليم الشيفت</h3>
            <div className="field"><label>حالة المريض</label>
              <div className="grid-3">
                {[["stable", "مستقرة"], ["needs_follow_up", "محتاجة متابعة"], ["urgent", "عاجلة"]].map(([k, l]) => (
                  <button key={k} type="button" className={"btn btn-sm" + (condition === k ? " btn-primary" : "")} onClick={() => setCondition(k)}>{l}</button>
                ))}
              </div></div>
            <div className="field"><label>المطلوب من الممرض اللي بعدك</label>
              <textarea className="textarea" value={nextTodo} onChange={(e) => setNextTodo(e.target.value)} placeholder="مثلاً: جرعة الأنسولين الساعة 8، قياس سكر قبل الأكل" /></div>
            <div className="field"><label>مستلزمات قربت تخلص (افصل بفاصلة)</label>
              <input className="input" value={supplies} onChange={(e) => setSupplies(e.target.value)} placeholder="شاش، بلاستر، سرنجات" /></div>
          </>
        )}
        <button className="btn btn-primary m-btn-main" disabled={busy} onClick={submit}>{busy ? "بيحفظ..." : "احفظ التقرير وقفّل الزيارة"}</button>
      </div>
    </div>
  );
}
