"use client";

import "@/app/journey.css";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import { clock, dayText, endText, inText, shiftNow } from "@/lib/journey";
import { OutCost, usePolicy } from "@/components/nurse/ShiftRules";
import EmergencyButton from "@/components/nurse/EmergencyButton";
import CashCollect from "@/components/nurse/CashCollect";
import PatientHistory from "@/components/nurse/PatientHistory";
import PatientCase from "@/components/nurse/PatientCase";

export type Visit = {
  visit_id: string; status: string; request_code: number; service: string; service_kind: string;
  starts_at: string; ends_at: string; patient_name: string; age: number | null; gender: string | null;
  diagnosis: string | null; allergies: string | null; address: string; lat: number | null; lng: number | null;
  zone: string | null; amount: number; note: string | null; late_minutes: number | null;
  customer_left: number; cash_collected: number; session_no: number | null; sessions: number;
  district: string | null; distance_km: number | null; leave_at: string | null; eta_at: string | null; door_code: string | null;
  late_notices: number; problem_kind: string | null; problem_at: string | null;
  started_at: string | null; ended_at: string | null; due_at: string | null; early_minutes: number; can_continue: boolean;
};

const PHASES = ["قبل النزول", "في الطريق", "عند الباب", "الزيارة"];
const PHASE: Record<string, number> = { scheduled: 0, confirmed: 0, on_the_way: 1, arrived: 2, started: 3, handed_over: 3 };
const PROBLEMS = [
  { k: "address", label: "مش لاقي العنوان" },
  { k: "no_answer", label: "محدش بيفتح أو بيرد" },
  { k: "cannot_go", label: "حصل ظرف ومش هقدر أروح" },
  { k: "other", label: "حاجة تانية" },
];

/** The visit in hand: one phase, one instruction, one main button */
export default function VisitCard({ v, female, busy, msg, adminPhone, action, onAction, onPhoto, onContinue, reload }: {
  v: Visit; female: boolean; busy: boolean; adminPhone: string | null; action?: string;
  msg: { kind: "danger" | "success"; text: string; far?: boolean } | null;
  onAction: () => void; onPhoto: () => void; onContinue: () => void; reload: () => void;
}) {
  const supabase = supabaseBrowser();
  const [sheet, setSheet] = useState<"late" | "problem" | null>(null);
  const [kind, setKind] = useState("");
  const rules = usePolicy();
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [info, setInfo] = useState<{ kind: "danger" | "success"; text: string } | null>(null);
  const g = (f: string, m: string) => (female ? f : m);

  const phase = PHASE[v.status] ?? 0;
  // the hours on the card move on their own
  const [, tick] = useState(0);
  useEffect(() => { if (phase !== 3) return; const id = setInterval(() => tick((t) => t + 1), 30000); return () => clearInterval(id); }, [phase]);
  const shift = phase === 3 && v.started_at && v.due_at ? shiftNow(v.started_at, v.due_at, v.early_minutes) : null;
  const place = [v.address, v.district && !v.address.includes(v.district) ? v.district : null, v.zone && !v.address.includes(v.zone) ? v.zone : null].filter(Boolean).join("، ");
  const maps = v.lat && v.lng ? `https://www.google.com/maps/dir/?api=1&destination=${v.lat},${v.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
  // pressing "on the way" messages the family, so it opens only near the time
  const early = phase === 0 && new Date(v.starts_at).getTime() - Date.now() > 4 * 3600000;
  const leaveNow = v.leave_at && new Date(v.leave_at).getTime() <= Date.now();

  async function late(min: number) {
    setSaving(true); setInfo(null);
    const { data, error } = await supabase.rpc("visit_late", { p_visit: v.visit_id, p_minutes: min });
    setSaving(false); setSheet(null);
    setInfo(error ? { kind: "danger", text: errorText(error) } : { kind: "success", text: `العميل والإدارة عرفوا إنك هتوصل حوالي ${clock(data as string)}.` });
    if (!error) reload();
  }
  async function problem() {
    setSaving(true); setInfo(null);
    const { error } = await supabase.rpc("visit_problem", { p_visit: v.visit_id, p_kind: kind, p_note: note || null });
    setSaving(false); setSheet(null); setNote("");
    setInfo(error ? { kind: "danger", text: errorText(error) } : null);   // success shows as the standing notice
    if (!error) reload();
  }

  return (
    <div className="m-card j-focus">
      <div className="j-phases">{PHASES.map((p, i) => <span key={p} className={i < phase ? "done" : i === phase ? "now" : ""}>{p}</span>)}</div>

      {phase === 0 && v.can_continue && <>
        <div className="j-do">الشيفت الجديد جاهز</div>
        <p>{Number(v.sessions) > 1 && v.session_no ? `جلسة ${v.session_no} من ${v.sessions}، ` : ""}ميعادها {clock(v.starts_at)}</p>
      </>}
      {phase === 0 && !v.can_continue && <>
        <div className="j-do">{early ? `زيارتك ${dayText(v.starts_at)} الساعة ${clock(v.starts_at)}` : leaveNow ? g("اتحركي دلوقتي", "اتحرك دلوقتي") : v.leave_at ? `${g("انزلي", "انزل")} الساعة ${clock(v.leave_at)}` : `ميعادك الساعة ${clock(v.starts_at)}`}</div>
        <p>{early ? (v.leave_at ? `الأفضل ${g("تنزلي", "تنزل")} الساعة ${clock(v.leave_at)}` : "العنوان والتفاصيل تحت") : `الميعاد ${clock(v.starts_at)}${inText(v.starts_at) ? `، ${inText(v.starts_at)}` : ""}`}</p>
      </>}
      {phase === 1 && <>
        <div className="j-do">{g("روحي", "روح")} على {v.district || v.zone || "العنوان"}</div>
        <p>{v.eta_at ? `العميل مستنيك حوالي ${clock(v.eta_at)}` : `الميعاد ${clock(v.starts_at)}`}</p>
      </>}
      {phase === 2 && <>
        <div className="j-do">{g("قولي", "قول")} الكود ده للأسرة</div>
        <p>هيطابقوه باللي عندهم قبل ما يفتحوا</p>
        {v.door_code && <div className="j-code" aria-label={`كود الأمان ${v.door_code}`}>{v.door_code.split("").map((c, i) => <b key={i}>{c}</b>)}</div>}
        <div className="small" style={{ textAlign: "center" }}>قبل ما {g("تبدئي، اتأكدي", "تبدأ، اتأكد")} من اسم المريض والحساسية</div>
      </>}
      {phase === 3 && <>
        <div className="j-do">{shift ? (shift.over ? "وقت الشيفت خلص" : `فاضل ${shift.left}`) : "الزيارة شغالة"}</div>
        {v.started_at && <p>{shift ? <>بدأ {clock(v.started_at)}، وبيخلص <b>{endText(v.due_at!)}</b></> : `بدأت ${clock(v.started_at)}`}</p>}
        {shift && <div className="j-bar" role="progressbar" aria-label="وقت الشيفت" aria-valuenow={shift.percent} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${shift.percent}%` }} /></div>}
        {shift?.over && Date.now() - new Date(v.due_at!).getTime() > 60000 && <div className="alert alert-warning" style={{ marginTop: 10 }}>عدّى {shift.left} على نهاية الشيفت. {g("اكتبي التقرير وقفّليه", "اكتب التقرير وقفّله")} عشان وقتك يتسجل صح.</div>}
        <p>لما {g("تخلصي، اكتبي", "تخلص، اكتب")} التقرير عشان مبلغك يتسجل</p>
      </>}

      {v.allergies && <div className="j-allergy">⚠️ حساسية: {v.allergies}</div>}
      {v.problem_kind && <div className="alert alert-warning" style={{ marginTop: 10 }}>الإدارة اتبلغت ({PROBLEMS.find((p) => p.k === v.problem_kind)?.label}) وهتكلم الأسرة وتكلمك.</div>}
      {msg && !info && <div className={"alert alert-" + msg.kind} style={{ marginTop: 10 }}>{msg.text}</div>}
      {info && <div className={"alert alert-" + info.kind} style={{ marginTop: 10 }}>{info.text}</div>}

      {phase <= 1 && !v.can_continue && <a className={"btn btn-block"} style={{ marginTop: 12, minHeight: 48 }} href={maps} target="_blank" rel="noreferrer">🗺️ افتح الطريق على الخريطة</a>}
      {v.can_continue && phase === 0 && <>
        <button className="btn btn-primary m-btn-main" disabled={busy} onClick={() => { setInfo(null); onContinue(); }}>{busy ? "..." : "كمّل الشيفت الجديد"}</button>
        <div className="j-note" style={{ textAlign: "center", marginTop: 6 }}>لو {g("لسه عند المريض وماخرجتيش", "لسه عند المريض وماخرجتش")}. الشيفت الجديد بيبدأ من نهاية اللي قبله. لو {g("خرجتي وراجعة، دوسي", "خرجت وراجع، دوس")} &quot;اتحركت&quot;.</div>
      </>}
      {action && <button className={v.can_continue && phase === 0 ? "btn btn-block" : "btn btn-primary m-btn-main"} style={v.can_continue && phase === 0 ? { marginTop: 8, minHeight: 46 } : undefined} disabled={busy || early} onClick={() => { setInfo(null); onAction(); }}>{busy ? "..." : action}</button>}
      {early && <div className="j-note" style={{ textAlign: "center", marginTop: 6 }}>الزرار بيفتح قبل الميعاد بـ 4 ساعات، لأنه بيبعت للعميل إنك في الطريق.</div>}
      {msg?.far && <button className="btn btn-block" style={{ marginTop: 8 }} disabled={busy} onClick={onPhoto}>📷 صوّر الباب وسجّل الوصول</button>}

      {phase <= 2 && (
        <div className="j-pair" style={phase === 2 ? { gridTemplateColumns: "1fr" } : undefined}>
          {phase < 2 && <button className="btn" onClick={() => setSheet("late")}>هتأخر</button>}
          <button className="btn" onClick={() => { setKind(""); setSheet("problem"); }}>عندي مشكلة</button>
        </div>
      )}
      {phase >= 2 && <CashCollect visitId={v.visit_id} left={Number(v.customer_left || 0)} collected={Number(v.cash_collected || 0)} onDone={reload} />}
      {phase >= 1 && <EmergencyButton visitId={v.visit_id} adminPhone={adminPhone} />}

      <PatientCase visitId={v.visit_id} />
      <PatientHistory visitId={v.visit_id} />

      <dl className="kv" style={{ marginTop: 14 }}>
        <dt>المريض</dt><dd><b>{v.patient_name}</b>{v.age ? `، ${v.age} سنة` : ""}</dd>
        <dt>الخدمة</dt><dd>{v.service}{Number(v.sessions) > 1 && v.session_no ? ` · جلسة ${v.session_no} من ${v.sessions}` : ""}</dd>
        {v.diagnosis && <><dt>التشخيص</dt><dd>{v.diagnosis}</dd></>}
        {phase <= 2 && <><dt>العنوان</dt><dd>{place}</dd></>}
        {v.note && <><dt>ملاحظة</dt><dd>{v.note}</dd></>}
        <dt>مبلغك</dt><dd><b>{money(v.amount)}</b></dd>
        <dt>رقم الطلب</dt><dd>#{v.request_code}</dd>
      </dl>
      {phase === 0 && (
        <div className="j-note">
          <b>قبل ما {g("تنزلي", "تنزل")}:</b> بطاقتك وكارنيهك، جوانتي ومطهر، والموبايل مشحون والـ GPS شغال. العلاج والمستلزمات عند المريض.
        </div>
      )}

      {sheet && (
        <div className="backdrop sheet-wrap" onClick={() => setSheet(null)}>
          <div className="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-grip" />
            {sheet === "late" ? <>
              <h2>هتتأخر قد إيه؟</h2>
              <div className="small muted">الوقت الجديد هيوصل للعميل والإدارة على طول.</div>
              <div className="j-opts two">{[10, 20, 30, 45].map((m) => <button key={m} className="btn" disabled={saving} onClick={() => late(m)}>{m === 10 ? "10 دقايق" : `${m} دقيقة`}</button>)}</div>
            </> : <>
              <h2>إيه المشكلة؟</h2>
              <div className="j-opts">{PROBLEMS.filter((p) => p.k !== "cannot_go" || phase < 2).map((p) => <button key={p.k} className={"btn" + (kind === p.k ? " btn-primary" : "")} onClick={() => setKind(p.k)}>{p.label}</button>)}</div>
              <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder="تفاصيل سريعة (اختياري)" />
              {kind === "cannot_go" && <OutCost startsAt={v.starts_at} rules={rules} />}
              <button className="btn btn-primary m-btn-main" style={{ marginTop: 0 }} disabled={saving || !kind} onClick={problem}>{saving ? "بيبعت..." : "بلّغ الإدارة"}</button>
              {adminPhone && <a className="btn btn-block" href={`tel:${adminPhone}`}>📞 كلم الإدارة</a>}
            </>}
            <button className="btn btn-ghost" onClick={() => setSheet(null)}>إغلاق</button>
          </div>
        </div>
      )}
    </div>
  );
}
