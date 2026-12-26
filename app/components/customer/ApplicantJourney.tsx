"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { durationText, errorText } from "@/lib/format";
import { STEP_OF } from "@/lib/hiring";
import { NURSE_URL } from "@/lib/site";
import StepTrack from "@/components/StepTrack";
import { useT } from "@/components/I18n";
import { localeOf, pageLang } from "@/lib/i18n";

type Orientation = { id: string; starts_at: string; minutes: number; mode: string; place: string };
type Info = {
  name: string; stage: string; category: string | null; interview_at: string | null; meet_link: string | null; screen_note: string | null;
  reject_reason: string | null; interviewer: string; minutes: number; orientation: Orientation | null;
  account: boolean; docs_status: string | null; contract: boolean;
};
type Slot = { slot: string; label: string };
type Session = { id: string; starts_at: string; minutes: number; mode: string; seats: number };

const TZ = { timeZone: "Africa/Cairo" } as const;
const dayKey = (iso: string) => new Intl.DateTimeFormat("en-CA", { ...TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString(localeOf(pageLang()), { ...TZ, weekday: "long", day: "numeric", month: "long" });
const whenText = (iso: string) => new Date(iso).toLocaleString(localeOf(pageLang()), { ...TZ, weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
const soon = (iso: string) => new Date(iso).getTime() < Date.now() + 2 * 3600000;   // too close to change
const isUrl = (s: string) => /^https?:\/\//i.test(s.trim());

/** The applicant's own page: the five steps, where they are, and the one thing to do now */
export default function ApplicantJourney({ token }: { token: string }) {
  const { t } = useT();
  const supabase = supabaseBrowser();
  const [info, setInfo] = useState<Info | null | undefined>(undefined);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [day, setDay] = useState("");
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [change, setChange] = useState(false);

  const load = useCallback(async () => {
    const a = await supabase.rpc("public_applicant", { p_token: token });
    const me = (a.data as Info) || null;
    if (a.error && /fetch|network/i.test(a.error.message)) { setError(errorText(a.error)); return; }   // offline is not a wrong link
    if (me && ["screening", "interview"].includes(me.stage)) {
      const { data } = await supabase.rpc("interview_slots", { p_token: token });
      const list = (data as Slot[]) || [];
      setSlots(list);
      setDay((d) => d || (list[0] ? dayKey(list[0].slot) : ""));
    }
    if (me?.stage === "orientation") {
      const { data } = await supabase.rpc("orientation_slots", { p_token: token });
      setSessions((data as Session[]) || []);
    }
    setInfo(me);
  }, [supabase, token]);
  useEffect(() => {
    load();
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [load]);
  // the Meet link arrives a few seconds after booking
  useEffect(() => {
    if (info?.stage !== "interview" || info.meet_link) return;
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [info, load]);

  const days = useMemo(() => [...new Set(slots.map((s) => dayKey(s.slot)))], [slots]);

  async function book(fn: "book_interview" | "book_orientation", args: Record<string, string>) {
    setBusy(true); setError("");
    const { error } = await supabase.rpc(fn, { p_token: token, ...args });
    setBusy(false); setPick("");
    if (error) setError(errorText(error)); else setChange(false);
    load();
  }

  if (info === undefined) return <div className="m-card empty">{error || t("بيحمّل...")}</div>;
  if (info === null) return <div className="m-card empty">{t("اللينك ده مش صحيح.")}</div>;

  if (info.stage === "applied") return <div className="m-card small">{t("شكراً على تقديمك يا {name}. للأسف مش مناسب دلوقتي{x}، وبنحتفظ ببياناتك.", { name: info.name, x: info.screen_note ? ` (${info.screen_note})` : "" })}</div>;
  if (info.stage === "rejected") return <div className="m-card small">{t("شكراً على وقتك يا {name}. للأسف ماكملناش في التقديم ده{x}. تقدر تقدّم تاني بعد 90 يوم.", { name: info.name, x: info.reject_reason ? `: ${info.reject_reason}` : "" })}</div>;

  const err = error && <div className="alert alert-danger small" role="alert">{error}</div>;

  const interviewPicker = (
    <>
      <b>{t("اختار ميعاد الإنترفيو")}</b>
      <div className="small muted">{t("أونلاين على جوجل ميت مع {x}، حوالي {minutes} دقيقة.", { x: info.interviewer || t("فريق {brand}"), minutes: info.minutes })}</div>
      {slots.length === 0 ? <div className="alert alert-warning small">{t("مفيش مواعيد فاضية دلوقتي. هنكلمك على واتساب أول ما يبقى فيه.")}</div> : (
        <>
          <div className="row" style={{ gap: 6, overflowX: "auto", flexWrap: "nowrap", paddingBottom: 4 }}>
            {days.map((d) => (
              <button key={d} type="button" aria-pressed={day === d} className={"btn btn-sm" + (day === d ? " btn-primary" : "")} style={{ flexShrink: 0 }} onClick={() => { setDay(d); setPick(""); }}>
                {dayLabel(slots.find((s) => dayKey(s.slot) === d)!.slot)}</button>
            ))}
          </div>
          <div className="slot-grid">
            {slots.filter((s) => dayKey(s.slot) === day).map((s) => (
              <button key={s.slot} type="button" aria-pressed={pick === s.slot} className={"btn btn-sm" + (pick === s.slot ? " btn-primary" : "")} onClick={() => setPick(s.slot)}>{t(s.label)}</button>
            ))}
          </div>
          <button className="btn btn-primary" disabled={!pick || busy} onClick={() => book("book_interview", { p_at: pick })}>{busy ? "..." : t("احجز الميعاد ده")}</button>
        </>
      )}
      {err}
    </>
  );

  const others = sessions.filter((s) => s.id !== info.orientation?.id);
  const orientationPicker = (
    <>
      <b>{t("اختار ميعاد الأورينتيشن")}</b>
      {others.length === 0 ? <div className="alert alert-warning small">{t("مفيش مواعيد مفتوحة دلوقتي. أول ما نفتح ميعاد هنكلمك على واتساب، وتختاره من نفس اللينك ده.")}</div> : (
        <>
          {others.map((s) => (
            <button key={s.id} type="button" aria-pressed={pick === s.id} className={"ob-pick" + (pick === s.id ? " on" : "")} onClick={() => setPick(s.id)}>
              <b>{whenText(s.starts_at)}</b>
              <span className="small muted">{s.mode === "online" ? t("أونلاين") : t("حضور في المكان")} · {durationText(s.minutes)}{s.seats <= 3 ? ` · ${s.seats === 1 ? t("فاضل مكان واحد") : s.seats === 2 ? t("فاضل مكانين") : t("فاضل 3 أماكن")}` : ""}</span>
            </button>
          ))}
          <button className="btn btn-primary" disabled={!pick || busy} onClick={() => book("book_orientation", { p_session: pick })}>{busy ? "..." : t("احجز الميعاد ده")}</button>
        </>
      )}
      {err}
    </>
  );
  const changeBtn = <button className="btn btn-ghost btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => { setChange(true); setPick(""); }}>{t("محتاج أغيّر الميعاد")}</button>;

  const o = info.orientation;
  const papers = info.category === "aide" ? t("البطاقة، والفيش والتشبيه") : t("البطاقة، وكارنيه النقابة، وترخيص المزاولة، والفيش والتشبيه");
  const doneAll = info.stage === "accepted";

  return (
    <div className="stack">
      <div className="m-card">
        <b>{t("أهلاً {name} 👋", { name: info.name })}</b>
        <div className="small muted">{doneAll ? t("خلصت كل الخطوات. إنت شغال معانا ✓") : t("دي خطواتك لحد ما تبدأ شغل معانا. احتفظ باللينك ده، هتلاقي فيه دايماً المطلوب منك.")}</div>
      </div>
      <div className="m-card">
        <StepTrack current={STEP_OF[info.stage] ?? 0}>
          {info.stage === "screening" && interviewPicker}
          {info.stage === "interview" && info.interview_at && (
            <>
              <div><b>{t("الإنترفيو بتاعك محدد ✓")}</b><div>{whenText(info.interview_at)}</div></div>
              {info.meet_link
                ? <a className="btn btn-primary" href={info.meet_link} target="_blank" rel="noreferrer">{t("افتح لينك جوجل ميت")}</a>
                : <div className="small muted">{t("لينك الاجتماع بيتجهز، وهيوصلك على الواتساب خلال دقيقة.")}</div>}
              <div className="small muted">{t("هيوصلك تذكير قبلها بساعة. ادخل من مكان هادي والنت فيه كويس. وبعد الإنترفيو هتلاقي النتيجة هنا.")}</div>
              {change ? interviewPicker : !soon(info.interview_at) && changeBtn}
            </>
          )}
          {info.stage === "orientation" && (
            <>
              {o ? (
                <>
                  <div><b>{t("الأورينتيشن بتاعك محدد ✓")}</b><div>{whenText(o.starts_at)} · {durationText(o.minutes)}</div></div>
                  {isUrl(o.place)
                    ? <a className="btn btn-primary" href={o.place} target="_blank" rel="noreferrer">{o.mode === "online" ? t("افتح لينك الدخول") : t("افتح المكان على الخريطة")}</a>
                    : <div className="small">{o.mode === "online" ? t("لينك الدخول") : t("المكان")}: <b>{o.place}</b></div>}
                  {change ? orientationPicker : !soon(o.starts_at) && changeBtn}
                </>
              ) : orientationPicker}
              <div className="alert alert-info small"><b>{t("جهّز ورقك من دلوقتي:")}</b>{" "}{t("{papers}. الفيش بياخد كام يوم، فابدأ فيه الأول. هترفعهم بعد الأورينتيشن.", { papers })}</div>
            </>
          )}
          {info.stage === "documents" && (!info.account
            ? <div className="small">{t("مبروك، عدّيت الأورينتيشن 🎉 بنجهّزلك حسابك على التطبيق، وبيانات الدخول هتوصلك على الواتساب.")}</div>
            : (
              <>
                <ul className="ob-list">
                  <li className={["pending", "approved"].includes(info.docs_status || "") ? "ok" : ""}>
                    {info.docs_status === "approved" ? t("ورقك اتقبل") : info.docs_status === "pending" ? t("ورقك وصل وبنراجعه") : info.docs_status === "rejected" ? t("ورقك محتاج تعديل") : t("ارفع ورقك: {papers}", { papers })}</li>
                  <li className={info.contract ? "ok" : ""}>{info.contract ? t("وافقت على العقد") : t("وافق على عقد العمل الحر")}</li>
                </ul>
                <a className="btn btn-primary" href={`${NURSE_URL}/nurse`}>{t("افتح التطبيق")}</a>
                <div className="small muted">{t("ادخل بالرقم والباسورد اللي وصلوك على الواتساب.")}</div>
              </>
            ))}
        </StepTrack>
        {doneAll && <a className="btn btn-primary btn-block" style={{ marginTop: 12 }} href={`${NURSE_URL}/nurse`}>{t("افتح التطبيق وسجّل إتاحتك")}</a>}
      </div>
    </div>
  );
}
