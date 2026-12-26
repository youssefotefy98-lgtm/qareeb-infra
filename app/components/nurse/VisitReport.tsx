"use client";

import { useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { CONDITION } from "@/lib/report";
import { END_REASON, endText, shiftNow } from "@/lib/journey";
import { readVital } from "@/lib/vitals";
import { vitalProblem } from "@/lib/numbers";
import SuppliesPicker, { type SupplyItem } from "./SuppliesPicker";
import { useT } from "@/components/I18n";

const VITALS: { key: string; label: string; placeholder: string; mode: "text" | "decimal" }[] = [
  { key: "bp", label: "الضغط", placeholder: "120/80", mode: "text" },
  { key: "pulse", label: "النبض", placeholder: "80", mode: "decimal" },
  { key: "temp", label: "الحرارة", placeholder: "37", mode: "decimal" },
  { key: "sugar", label: "السكر", placeholder: "140", mode: "decimal" },
  { key: "spo2", label: "الأكسجين %", placeholder: "97", mode: "decimal" },
];

export default function VisitReport({ visitId, shift, isShift, female, onDone, onCancel }: {
  visitId: string; shift: { start: string; due: string; early: number } | null; isShift: boolean; female: boolean; onDone: () => void; onCancel: () => void;
}) {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [vitals, setVitals] = useState<Record<string, string>>({});
  const [wrong, setWrong] = useState<Record<string, string>>({});   // shown under the reading as soon as she leaves it
  const [meds, setMeds] = useState("");
  const [notes, setNotes] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [condition, setCondition] = useState("");   // chosen every time: a ready answer would hide an urgent patient
  const [privateNote, setPrivateNote] = useState("");
  const [nextTodo, setNextTodo] = useState("");
  const [supplies, setSupplies] = useState("");
  const [list, setList] = useState<SupplyItem[]>([]);      // empty while ordering supplies is off
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [endReason, setEndReason] = useState("");
  const [endNote, setEndNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const g = (f: string, m: string) => (female ? f : m);
  const time = shift && shiftNow(shift.start, shift.due, shift.early);

  useEffect(() => { supabase.rpc("supply_list", { p_visit: visitId }).then(({ data }: { data: SupplyItem[] | null }) => setList(data || [])); }, [supabase, visitId]);

  // what is typed stays on this phone until the report is saved: opening the camera or a call can close the page
  const key = `qareeb-report-${visitId}`;
  const restored = useRef(false);
  useEffect(() => {
    try {
      const d = JSON.parse(localStorage.getItem(key) || "null");
      if (d) { setVitals(d.vitals || {}); setMeds(d.meds || ""); setNotes(d.notes || ""); setCondition(d.condition || ""); setPrivateNote(d.privateNote || ""); setNextTodo(d.nextTodo || ""); setSupplies(d.supplies || ""); setPicked(d.picked || {}); }
    } catch { /* storage off or unreadable: start empty */ }
  }, [key]);
  useEffect(() => {
    if (!restored.current) { restored.current = true; return; }   // the first run would write the empty form over the draft
    try { localStorage.setItem(key, JSON.stringify({ vitals, meds, notes, condition, privateNote, nextTodo, supplies, picked })); } catch { /* storage off */ }
  }, [key, vitals, meds, notes, condition, privateNote, nextTodo, supplies, picked]);

  // what is wrong with a typed reading, or null: it cannot be read, or no person can have it
  function problemOf(x: (typeof VITALS)[number], typed: string) {
    if (!typed.trim()) return null;
    const value = readVital(x.key, typed);
    const p = value === null ? t("{label}: \"{x}\" مش واضح. {x2} بالشكل ده: {placeholder}.", { label: x.label, x: typed.trim(), x2: g(t("اكتبيه"), t("اكتبه")), placeholder: x.placeholder }) : vitalProblem(x.key, value) && t("{key} {x} تاني.", { key: vitalProblem(x.key, value), x: g(t("راجعي الجهاز واكتبيه"), t("راجع الجهاز واكتبه")) });
    // the meter shows HI or LO instead of a number exactly when the patient is in danger
    return p && x.key === "sugar" ? t("{p} لو الجهاز كاتب HI أو LO، {x} \"عاجلة\".", { p, x: g(t("سيبي الخانة فاضية واكتبيها في الملاحظات واختاري"), t("سيب الخانة فاضية واكتبها في الملاحظات واختار")) }) : p;
  }

  async function submit() {
    const early = !!shift && shiftNow(shift.start, shift.due, shift.early).early;   // asked again now: writing takes minutes
    if (early && !endReason) { setError(t("اختار سبب إنهاء الشيفت بدري")); return; }
    if (early && endReason === "other" && !endNote.trim()) { setError(t("اكتب سبب إنهاء الشيفت بدري")); return; }
    if (!notes.trim() && Object.values(vitals).every((v) => !v)) { setError(t("اكتب ملاحظة أو قياس واحد على الأقل")); return; }
    if (!condition) { setError(t("اختار حالة المريض دلوقتي")); return; }
    if (isShift && !nextTodo.trim()) { setError(t("اكتب المطلوب من الممرض اللي بعدك")); return; }
    // a reading that cannot be read or cannot be true stops here, so it is never saved
    const v: Record<string, string | number> = {};
    for (const x of all(VITALS)) {
      const typed = vitals[x.key] || "";
      if (!typed.trim()) continue;
      const problem = problemOf(x, typed);
      if (problem) { setError(problem); return; }
      v[x.key] = readVital(x.key, typed)!;
    }
    setBusy(true); setError("");
    try {
      // first, so a refused quantity stops here with nothing saved yet. Sending the same list twice orders once
      const wanted = list.filter((i) => picked[i.id]);
      if (wanted.length) {
        const s = await supabase.rpc("request_supplies", { p_visit: visitId, p_items: wanted.map((i) => ({ id: i.id, qty: picked[i.id] })) });
        if (s.error) throw s.error;
      }
      const { data: { user } } = await supabase.auth.getUser();
      const paths: string[] = [];
      for (const f of photos) {
        const path = `${user?.id}/${visitId}-report-${Date.now()}-${paths.length}.jpg`;
        const { error } = await supabase.storage.from("visit-photos").upload(path, f, { contentType: f.type || "image/jpeg" });
        if (error) throw error;
        paths.push(path);
      }
      const medications = meds.split("\n").map((m) => m.trim()).filter(Boolean).map((name) => ({ name, given: true }));
      const r = await supabase.rpc("submit_visit_report", { p_visit: visitId, p_vitals: v, p_medications: medications, p_notes: notes || null, p_photos: paths,
        p_condition: condition, p_private_note: privateNote || null });
      if (r.error) throw r.error;
      if (isShift) {
        const h = await supabase.rpc("submit_handover", {
          p_visit: visitId, p_condition: condition, p_next_todo: nextTodo, p_summary: notes || null,
          p_supplies_low: [...wanted.map((i) => i.name_ar), ...supplies.split(/[,،\n]/).map((s) => s.trim()).filter(Boolean)],
        });
        if (h.error) throw h.error;
      }
      const c = await supabase.rpc("complete_visit", early ? { p_visit: visitId, p_end_reason: endReason, p_end_note: endNote || null } : { p_visit: visitId });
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
        <div className="row-between"><h2>{t("تقرير الزيارة")}</h2><button className="btn btn-ghost btn-sm" onClick={onCancel}>{t("إغلاق")}</button></div>
        <div className="alert alert-info">{t("أهل المريض هيقروا التقرير ده. {x} بكلام بسيط وواضح.", { x: g(t("اكتبيه"), t("اكتبه")) })}</div>
        {time?.early && (
          <div className="alert alert-warning stack" style={{ gap: 8 }}>
            <b>{t("الشيفت بيخلص {due}، ولسه فاضل {left}.", { due: endText(shift!.due), left: time.left })}</b>
            <span>{t("لو {x} دلوقتي، {x2} السبب. الإدارة هيوصلها تنبيه.", { x: g(t("هتقفليه"), t("هتقفله")), x2: g(t("اختاري"), t("اختار")) })}</span>
            <div className="row" role="group" aria-label={t("سبب الإنهاء بدري")}>
              {Object.entries(all(END_REASON)).map(([k, l]) => <button key={k} type="button" aria-pressed={endReason === k} className={"btn btn-sm" + (endReason === k ? " btn-primary" : "")} onClick={() => { setEndReason(k); setError(""); }}>{l}</button>)}
            </div>
            {endReason && <input className="input" aria-label={t("تفاصيل السبب")} value={endNote} onChange={(e) => setEndNote(e.target.value)} placeholder={endReason === "other" ? t("اكتب السبب") : t("تفاصيل (اختياري)")} />}
          </div>
        )}
        <h3 className="section-title">{t("القياسات")}</h3>
        <div className="grid-3">
          {all(VITALS).map((x) => (
            <div key={x.key} className="field">
              <label htmlFor={"vital-" + x.key}>{x.label}</label>
              <input id={"vital-" + x.key} className="input ltr" style={{ display: "block", ...(wrong[x.key] ? { borderColor: "var(--danger)" } : {}) }} inputMode={x.mode} placeholder={x.placeholder}
                aria-invalid={!!wrong[x.key]} value={vitals[x.key] || ""} onBlur={(e) => setWrong({ ...wrong, [x.key]: problemOf(x, e.target.value) || "" })}
                onChange={(e) => { setVitals({ ...vitals, [x.key]: e.target.value }); setWrong({ ...wrong, [x.key]: "" }); setError(""); }} />
            </div>
          ))}
        </div>
        {all(VITALS).filter((x) => wrong[x.key]).map((x) => <div key={x.key} className="alert alert-danger small" role="alert">{wrong[x.key]}</div>)}
        <div className="field"><label>{t("الأدوية والمحاليل اللي اتدت (كل واحد في سطر)")}</label>
          <textarea className="textarea" value={meds} onChange={(e) => setMeds(e.target.value)} placeholder={t("محلول ملح 500 مل\nسيفترياكسون 1 جم")} /></div>
        <div className="field"><label>{t("ملاحظاتك للأهل عن الحالة")}</label>
          <textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("عملت إيه، وحالة المريض، وإيه اللي ياخدوا بالهم منه")} /></div>
        <div className="field"><label>{t("حالة المريض دلوقتي")}</label>
          <div className="grid-3">
            {Object.entries(all(CONDITION)).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={condition === k} className={"btn btn-sm" + (condition === k ? (k === "urgent" ? " btn-danger-solid" : " btn-primary") : "")} onClick={() => { setCondition(k); setError(""); }}>{l}</button>
            ))}
          </div>
        </div>
        {condition === "urgent" && (
          <div className="alert alert-danger">
            <b>{t("لو فيه خطر على حياته، {x} الإسعاف", { x: g(t("كلمي"), t("كلم")) })}{" "}<a href="tel:123">123</a>{" "}{t("الأول.")}</b>
            <div style={{ marginTop: 4 }}>{t("{x} الطبيب المعالج {x2} أهله دلوقتي. الإدارة هيوصلها تنبيه أول ما {x3} التقرير.", { x: g(t("كلمي"), t("كلم")), x2: g(t("وبلّغي"), t("وبلّغ")), x3: g(t("تحفظي"), t("تحفظ")) })}</div>
          </div>
        )}
        <div className="field"><label>{t("صور (جرح، روشتة، ... اختياري، للإدارة بس)")}</label>
          <input type="file" accept="image/*" multiple capture="environment" onChange={(e) => setPhotos(Array.from(e.target.files || []).slice(0, 4))} />
          {photos.length > 0 && <span className="small muted">{t("{length} صورة", { length: photos.length })}</span>}
        </div>
        {list.length > 0 && <SuppliesPicker items={list} picked={picked} onChange={setPicked} female={female} />}
        {isShift && (
          <>
            <h3 className="section-title">{t("تسليم الشيفت")}</h3>
            <div className="field"><label>{t("المطلوب من الممرض اللي بعدك")}</label>
              <textarea className="textarea" value={nextTodo} onChange={(e) => setNextTodo(e.target.value)} placeholder={t("مثلاً: جرعة الأنسولين الساعة 8، قياس سكر قبل الأكل")} /></div>
            <div className="field"><label>{t("{x} (افصل بفاصلة)", { x: list.length ? t("حاجات تانية قربت تخلص، للممرض اللي بعدك") : t("مستلزمات قربت تخلص") })}</label>
              <input className="input" value={supplies} onChange={(e) => setSupplies(e.target.value)} placeholder={t("شاش، بلاستر، سرنجات")} /></div>
          </>
        )}
        <div className="field"><label>{t("ملاحظة للإدارة بس (اختياري، الأهل مش هيشوفوها)")}</label>
          <textarea className="textarea" value={privateNote} onChange={(e) => setPrivateNote(e.target.value)} placeholder={t("أي حاجة تخص الشغل أو الأسرة ولازم الإدارة تعرفها")} /></div>
        {error && <div className="alert alert-danger" role="alert">{error}</div>}
        <button className="btn btn-primary m-btn-main" disabled={busy} onClick={submit}>{busy ? t("بيحفظ...") : t("احفظ التقرير وقفّل الزيارة")}</button>
      </div>
    </div>
  );
}
