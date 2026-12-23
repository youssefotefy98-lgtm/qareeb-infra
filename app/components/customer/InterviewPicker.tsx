"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";

type Info = { name: string; stage: string; interview_at: string | null; meet_link: string | null; screen_note: string | null; reject_reason: string | null; interviewer: string; minutes: number };
type Slot = { slot: string; label: string };
const dayKey = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", weekday: "long", day: "numeric", month: "long" });
const whenText = (iso: string) => new Date(iso).toLocaleString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });

/** The applicant's own page: pick or change the interview time, see the Meet link */
export default function InterviewPicker({ token }: { token: string }) {
  const supabase = supabaseBrowser();
  const [info, setInfo] = useState<Info | null | undefined>(undefined);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [day, setDay] = useState("");
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [change, setChange] = useState(false);

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([supabase.rpc("public_applicant", { p_token: token }), supabase.rpc("interview_slots", { p_token: token })]);
    setInfo((a.data as Info) || null);
    const list = (b.data as Slot[]) || [];
    setSlots(list);
    setDay((d) => d || (list[0] ? dayKey(list[0].slot) : ""));
  }, [supabase, token]);
  useEffect(() => { load(); }, [load]);
  // the Meet link arrives a few seconds after booking
  useEffect(() => {
    if (info?.stage !== "interview" || info.meet_link) return;
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [info, load]);

  const days = useMemo(() => [...new Set(slots.map((s) => dayKey(s.slot)))], [slots]);
  const daySlots = slots.filter((s) => dayKey(s.slot) === day);

  async function book() {
    setBusy(true); setError("");
    const { error } = await supabase.rpc("book_interview", { p_token: token, p_at: pick });
    setBusy(false);
    if (error) { setError(errorText(error)); load(); return; }
    setChange(false); setPick(""); load();
  }

  if (info === undefined) return <div className="m-card empty">بيحمّل...</div>;
  if (info === null) return <div className="m-card empty">اللينك ده مش صحيح.</div>;

  const picker = (
    <div className="m-card stack">
      <b>اختار ميعاد الإنترفيو</b>
      <div className="small muted">أونلاين على جوجل ميت مع {info.interviewer || "فريق قريب"}، حوالي {info.minutes} دقيقة.</div>
      {slots.length === 0 ? <div className="alert alert-warning small">مفيش مواعيد فاضية دلوقتي. هنكلمك على واتساب أول ما يبقى فيه.</div> : (
        <>
          <div className="row" style={{ gap: 6, overflowX: "auto", flexWrap: "nowrap", paddingBottom: 4 }}>
            {days.map((d) => {
              const first = slots.find((s) => dayKey(s.slot) === d)!;
              return <button key={d} type="button" className={"btn btn-sm" + (day === d ? " btn-primary" : "")} style={{ flexShrink: 0 }} onClick={() => { setDay(d); setPick(""); }}>{dayLabel(first.slot)}</button>;
            })}
          </div>
          <div className="slot-grid">
            {daySlots.map((s) => (
              <button key={s.slot} type="button" className={"btn btn-sm" + (pick === s.slot ? " btn-primary" : "")} onClick={() => setPick(s.slot)}>{s.label}</button>
            ))}
          </div>
          <button className="btn btn-primary" disabled={!pick || busy} onClick={book}>{busy ? "..." : "احجز الميعاد ده"}</button>
        </>
      )}
      {error && <div className="alert alert-danger small">{error}</div>}
    </div>
  );

  return (
    <div className="stack">
      <div className="m-card"><b>أهلاً {info.name} 👋</b></div>
      {info.stage === "screening" && (<><div className="alert alert-success">تقديمك اتقبل مبدئياً ✓ فاضل خطوة واحدة: اختار ميعاد الإنترفيو.</div>{picker}</>)}
      {info.stage === "interview" && info.interview_at && (
        <>
          <div className="m-card stack">
            <b>الإنترفيو بتاعك محدد ✓</b>
            <div>{whenText(info.interview_at)}</div>
            {info.meet_link
              ? <a className="btn btn-primary" href={info.meet_link} target="_blank" rel="noreferrer">افتح لينك جوجل ميت</a>
              : <div className="small muted">لينك الاجتماع بيتجهز، وهيوصلك على الواتساب خلال دقيقة.</div>}
            <div className="small muted">هيوصلك تذكير قبلها بساعة. ادخل من مكان هادي والنت فيه كويس، وخلي البطاقة والكارنيه جنبك.</div>
            {!change && <button className="btn btn-ghost btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => setChange(true)}>محتاج أغيّر الميعاد</button>}
          </div>
          {change && picker}
        </>
      )}
      {["documents", "accepted"].includes(info.stage) && (
        <div className="m-card stack">
          <b>{info.stage === "accepted" ? "إنت شغال معانا ✓" : "مبروك، عدّيت الإنترفيو 🎉"}</b>
          <div className="small">{info.stage === "accepted" ? "ادخل على التطبيق وسجّل إتاحتك عشان تبدأ تستقبل طلبات." : "هيوصلك على الواتساب بيانات الدخول على تطبيق قريب. ارفع ورقك من \"حسابي\" ووافق على العقد، وبعد المراجعة تبدأ تستقبل طلبات."}</div>
          <Link className="btn btn-primary" href="/nurse">افتح التطبيق</Link>
        </div>
      )}
      {info.stage === "applied" && <div className="m-card small">شكراً على تقديمك. للأسف مش مناسب دلوقتي{info.screen_note ? ` (${info.screen_note})` : ""}، وبنحتفظ ببياناتك.</div>}
      {info.stage === "rejected" && <div className="m-card small">شكراً على وقتك. للأسف ماكملناش في التقديم ده{info.reject_reason ? `: ${info.reject_reason}` : ""}. تقدر تقدّم تاني بعد 90 يوم.</div>}
    </div>
  );
}
