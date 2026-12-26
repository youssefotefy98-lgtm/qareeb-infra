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
import { useT } from "@/components/I18n";
import PatientCase from "@/components/nurse/PatientCase";

export type Visit = {
  visit_id: string; status: string; request_code: number; service: string; service_kind: string;
  starts_at: string; ends_at: string; patient_name: string; age: number | null; gender: string | null;
  diagnosis: string | null; allergies: string | null; address: string; lat: number | null; lng: number | null;
  zone: string | null; amount: number; note: string | null; late_minutes: number | null;
  cash_collected: number; session_no: number | null; sessions: number;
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
  const { t: say, all } = useT();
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
    setInfo(error ? { kind: "danger", text: errorText(error) } : { kind: "success", text: say("العميل والإدارة عرفوا إنك هتوصل حوالي {x}.", { x: clock(data as string) }) });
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
      <div className="j-phases">{all(PHASES).map((p, i) => <span key={p} className={i < phase ? "done" : i === phase ? "now" : ""}>{p}</span>)}</div>

      {phase === 0 && v.can_continue && <>
        <div className="j-do">{say("الشيفت الجديد جاهز")}</div>
        <p>{say("{x}ميعادها {starts_at}", { x: Number(v.sessions) > 1 && v.session_no ? say("جلسة {session_no} من {sessions}، ", { session_no: v.session_no, sessions: v.sessions }) : "", starts_at: clock(v.starts_at) })}</p>
      </>}
      {phase === 0 && !v.can_continue && <>
        <div className="j-do">{early ? say("زيارتك {starts_at} الساعة {starts_at2}", { starts_at: dayText(v.starts_at), starts_at2: clock(v.starts_at) }) : leaveNow ? g(say("اتحركي دلوقتي"), say("اتحرك دلوقتي")) : v.leave_at ? say("{x} الساعة {leave_at}", { x: g(say("انزلي"), say("انزل")), leave_at: clock(v.leave_at) }) : say("ميعادك الساعة {starts_at}", { starts_at: clock(v.starts_at) })}</div>
        <p>{early ? (v.leave_at ? say("الأفضل {x} الساعة {leave_at}", { x: g(say("تنزلي"), say("تنزل")), leave_at: clock(v.leave_at) }) : say("العنوان والتفاصيل تحت")) : say("الميعاد {starts_at}{x}", { starts_at: clock(v.starts_at), x: inText(v.starts_at) ? say("، {starts_at}", { starts_at: inText(v.starts_at) }) : "" })}</p>
      </>}
      {phase === 1 && <>
        <div className="j-do">{say("{x} على {x2}", { x: g(say("روحي"), say("روح")), x2: say(v.district) || say(v.zone) || say("العنوان") })}</div>
        <p>{v.eta_at ? say("العميل مستنيك حوالي {eta_at}", { eta_at: clock(v.eta_at) }) : say("الميعاد {starts_at}", { starts_at: clock(v.starts_at) })}</p>
      </>}
      {phase === 2 && <>
        <div className="j-do">{say("{x} الكود ده للأسرة", { x: g(say("قولي"), say("قول")) })}</div>
        <p>{say("هيطابقوه باللي عندهم قبل ما يفتحوا")}</p>
        {v.door_code && <div className="j-code" aria-label={say("كود الأمان {door_code}", { door_code: v.door_code })}>{v.door_code.split("").map((c, i) => <b key={i}>{c}</b>)}</div>}
        <div className="small" style={{ textAlign: "center" }}>{say("قبل ما {x} من اسم المريض والحساسية", { x: g(say("تبدئي، اتأكدي"), say("تبدأ، اتأكد")) })}</div>
      </>}
      {phase === 3 && <>
        <div className="j-do">{shift ? (shift.over ? say("وقت الشيفت خلص") : say("فاضل {left}", { left: shift.left })) : say("الزيارة شغالة")}</div>
        {v.started_at && <p>{shift ? <>{say("بدأ {started_at}، وبيخلص", { started_at: clock(v.started_at) })}{" "}<b>{endText(v.due_at!)}</b></> : say("بدأت {started_at}", { started_at: clock(v.started_at) })}</p>}
        {shift && <div className="j-bar" role="progressbar" aria-label={say("وقت الشيفت")} aria-valuenow={shift.percent} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${shift.percent}%` }} /></div>}
        {shift?.over && Date.now() - new Date(v.due_at!).getTime() > 60000 && <div className="alert alert-warning" style={{ marginTop: 10 }}>{say("عدّى {left} على نهاية الشيفت. {x} عشان وقتك يتسجل صح.", { left: shift.left, x: g(say("اكتبي التقرير وقفّليه"), say("اكتب التقرير وقفّله")) })}</div>}
        <p>{say("لما {x} التقرير عشان مبلغك يتسجل", { x: g(say("تخلصي، اكتبي"), say("تخلص، اكتب")) })}</p>
      </>}

      {v.allergies && <div className="j-allergy">{say("⚠️ حساسية: {allergies}", { allergies: v.allergies })}</div>}
      {v.problem_kind && <div className="alert alert-warning" style={{ marginTop: 10 }}>{say("الإدارة اتبلغت ({label}) وهتكلم الأسرة وتكلمك.", { label: all(PROBLEMS).find((p) => p.k === v.problem_kind)?.label })}</div>}
      {msg && !info && <div className={"alert alert-" + msg.kind} style={{ marginTop: 10 }}>{msg.text}</div>}
      {info && <div className={"alert alert-" + info.kind} style={{ marginTop: 10 }}>{info.text}</div>}

      {phase <= 1 && !v.can_continue && <a className={"btn btn-block"} style={{ marginTop: 12, minHeight: 48 }} href={maps} target="_blank" rel="noreferrer">{say("🗺️ افتح الطريق على الخريطة")}</a>}
      {v.can_continue && phase === 0 && <>
        <button className="btn btn-primary m-btn-main" disabled={busy} onClick={() => { setInfo(null); onContinue(); }}>{busy ? "..." : say("كمّل الشيفت الجديد")}</button>
        <div className="j-note" style={{ textAlign: "center", marginTop: 6 }}>{say("لو {x}. الشيفت الجديد بيبدأ من نهاية اللي قبله. لو {x2} \"اتحركت\".", { x: g(say("لسه عند المريض وماخرجتيش"), say("لسه عند المريض وماخرجتش")), x2: g(say("خرجتي وراجعة، دوسي"), say("خرجت وراجع، دوس")) })}</div>
      </>}
      {action && <button className={v.can_continue && phase === 0 ? "btn btn-block" : "btn btn-primary m-btn-main"} style={v.can_continue && phase === 0 ? { marginTop: 8, minHeight: 46 } : undefined} disabled={busy || early} onClick={() => { setInfo(null); onAction(); }}>{busy ? "..." : action}</button>}
      {early && <div className="j-note" style={{ textAlign: "center", marginTop: 6 }}>{say("الزرار بيفتح قبل الميعاد بـ 4 ساعات، لأنه بيبعت للعميل إنك في الطريق.")}</div>}
      {msg?.far && <button className="btn btn-block" style={{ marginTop: 8 }} disabled={busy} onClick={onPhoto}>{say("📷 صوّر الباب وسجّل الوصول")}</button>}

      {phase <= 2 && (
        <div className="j-pair" style={phase === 2 ? { gridTemplateColumns: "1fr" } : undefined}>
          {phase < 2 && <button className="btn" onClick={() => setSheet("late")}>{say("هتأخر")}</button>}
          <button className="btn" onClick={() => { setKind(""); setSheet("problem"); }}>{say("عندي مشكلة")}</button>
        </div>
      )}
      {phase >= 2 && <CashCollect visitId={v.visit_id} collected={Number(v.cash_collected || 0)} onDone={reload} />}
      {phase >= 1 && <EmergencyButton visitId={v.visit_id} adminPhone={adminPhone} />}

      <div className="small muted" style={{ marginTop: 12 }}>{say("🔒 التواصل مع الأسرة من خلال إدارة {brand} بس. ممنوع تاخد رقمهم أو تديهم رقمك، أو تتفق معاهم برّه المنصة.")}</div>

      <PatientCase visitId={v.visit_id} />
      <PatientHistory visitId={v.visit_id} />

      <dl className="kv" style={{ marginTop: 14 }}>
        <dt>{say("المريض")}</dt><dd><b>{v.patient_name}</b>{v.age ? say("، {age} سنة", { age: v.age }) : ""}</dd>
        <dt>{say("الخدمة")}</dt><dd>{say(v.service)}{Number(v.sessions) > 1 && v.session_no ? say(" · جلسة {session_no} من {sessions}", { session_no: v.session_no, sessions: v.sessions }) : ""}</dd>
        {v.diagnosis && <><dt>{say("التشخيص")}</dt><dd>{v.diagnosis}</dd></>}
        {phase <= 2 && <><dt>{say("العنوان")}</dt><dd>{place}</dd></>}
        {v.note && <><dt>{say("ملاحظة")}</dt><dd>{v.note}</dd></>}
        <dt>{say("مبلغك")}</dt><dd><b>{money(v.amount)}</b></dd>
        <dt>{say("رقم الطلب")}</dt><dd>#{v.request_code}</dd>
      </dl>
      {phase === 0 && (
        <div className="j-note">
          <b>{say("قبل ما {x}:", { x: g(say("تنزلي"), say("تنزل")) })}</b>{" "}{say("بطاقتك وكارنيهك، جوانتي ومطهر، والموبايل مشحون والـ GPS شغال. العلاج والمستلزمات عند المريض.")}
        </div>
      )}

      {sheet && (
        <div className="backdrop sheet-wrap" onClick={() => setSheet(null)}>
          <div className="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-grip" />
            {sheet === "late" ? <>
              <h2>{say("هتتأخر قد إيه؟")}</h2>
              <div className="small muted">{say("الوقت الجديد هيوصل للعميل والإدارة على طول.")}</div>
              <div className="j-opts two">{[10, 20, 30, 45].map((m) => <button key={m} className="btn" disabled={saving} onClick={() => late(m)}>{m === 10 ? say("10 دقايق") : say("{m} دقيقة", { m })}</button>)}</div>
            </> : <>
              <h2>{say("إيه المشكلة؟")}</h2>
              <div className="j-opts">{all(PROBLEMS).filter((p) => p.k !== "cannot_go" || phase < 2).map((p) => <button key={p.k} className={"btn" + (kind === p.k ? " btn-primary" : "")} onClick={() => setKind(p.k)}>{p.label}</button>)}</div>
              <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder={say("تفاصيل سريعة (اختياري)")} />
              {kind === "cannot_go" && <OutCost startsAt={v.starts_at} rules={rules} />}
              <button className="btn btn-primary m-btn-main" style={{ marginTop: 0 }} disabled={saving || !kind} onClick={problem}>{saving ? say("بيبعت...") : say("بلّغ الإدارة")}</button>
              {adminPhone && <a className="btn btn-block" href={`tel:${adminPhone}`}>{say("📞 كلم الإدارة")}</a>}
            </>}
            <button className="btn btn-ghost" onClick={() => setSheet(null)}>{say("إغلاق")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
