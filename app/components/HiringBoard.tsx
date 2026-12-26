"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { cairoLocalToIso, dateTime, durationText, errorText, waLink } from "@/lib/format";
import { CATEGORY_SHORT, INTERVIEW_QUESTIONS, ORIENTATION_TOPICS, PASS_SCORE, STEPS, STEP_OF, interviewResult } from "@/lib/hiring";
import { NURSE_URL, SITE_URL } from "@/lib/site";
import DocsReview from "@/components/DocsReview";
import HiringSources from "@/components/HiringSources";
import { sourceText } from "@/lib/team";
import { useT } from "@/components/I18n";
import { tr, inArabic } from "@/lib/i18n";

type Applicant = {
  id: string; full_name: string; phone: string; email: string | null; gender: string | null; category: string | null;
  zone_ids: number[]; has_license: boolean | null; has_syndicate: boolean | null; has_criminal_record: boolean | null;
  experience_years: number | null; skills: string[]; district: string | null; days_note: string | null; source: string | null;
  stage: string; stage_since: string; interview_at: string | null; meet_link: string | null; score: number | null; notes: string | null;
  interview_scores: Record<string, number> | null; orientation_id: string | null; orientation_missed: number; orientation_note: string | null;
  screen_note: string | null; reject_reason: string | null; token: string; nurse_id: string | null; created_at: string; activated_at: string | null;
  nurses: { docs_status: string; contract_accepted_at: string | null; criminal_waived_until: string | null; nurse_documents: { kind: string; verified: boolean }[] } | null;
};
type Session = { id: string; starts_at: string; minutes: number; mode: string; place: string; capacity: number; cancelled_at: string | null };
type Zone = { id: number; name_ar: string };
type Msg = { kind: "danger" | "success"; text: string } | null;
type Next = { who: "us" | "them" | "wait" | "none"; text: string };
const DAYS = ["الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"];

const past = (iso: string, mins = 0) => new Date(iso).getTime() + mins * 60000 < Date.now();
const daysIn = (a: Applicant) => Math.floor((Date.now() - new Date(a.stage_since).getTime()) / 86400000);
const daysText = (d: number) => (d < 1 ? tr("من النهارده") : d === 1 ? tr("من يوم") : d === 2 ? tr("من يومين") : d <= 10 ? tr("من {d} أيام", { d }) : tr("من {d} يوم", { d }));
const docOf = (a: Applicant, kind: string) => a.nurses?.nurse_documents?.find((d) => d.kind === kind);

/** The one thing that moves this person forward, and whose turn it is */
function nextFor(a: Applicant, sessions: Session[]): Next {
  const n = a.nurses;
  switch (a.stage) {
    case "applied": return { who: "none", text: a.screen_note || tr("ماعدّاش الفرز") };
    case "screening": return daysIn(a) >= 2 ? { who: "us", text: tr("ماحجزش إنترفيو، فكّره") } : { who: "them", text: tr("بيختار ميعاد الإنترفيو") };
    case "interview": return a.interview_at && past(a.interview_at) ? { who: "us", text: tr("سجّل نتيجة الإنترفيو") } : { who: "wait", text: tr("إنترفيو {interview_at}", { interview_at: dateTime(a.interview_at) }) };
    case "orientation": {
      const s = sessions.find((x) => x.id === a.orientation_id);
      if (s) return past(s.starts_at) ? { who: "us", text: tr("سجّل نتيجة الأورينتيشن") } : { who: "wait", text: tr("أورينتيشن {starts_at}", { starts_at: dateTime(s.starts_at) }) };
      if (!sessions.some((x) => isOpen(x))) return { who: "us", text: tr("افتح ميعاد أورينتيشن") };
      return daysIn(a) >= 2 ? { who: "us", text: tr("ماحجزش أورينتيشن، فكّره") } : { who: "them", text: tr("بيختار ميعاد الأورينتيشن") };
    }
    case "documents":
      if (!a.nurse_id) return { who: "us", text: tr("اعمله حساب على التطبيق") };
      if (n?.docs_status === "pending") return { who: "us", text: tr("راجع ورقه") };
      if (n?.docs_status === "approved") return { who: "them", text: tr("يوافق على العقد") };
      return daysIn(a) >= 5 ? { who: "us", text: tr("مارفعش ورقه، فكّره") } : { who: "them", text: n?.docs_status === "rejected" ? tr("يعدّل ورقه") : tr("يرفع ورقه والفيش") };
    case "accepted": {
      const fish = docOf(a, "criminal_record");
      if (n?.criminal_waived_until && fish && !fish.verified) return { who: "us", text: tr("راجع الفيش اللي رفعه") };
      if (n?.docs_status === "rejected") return { who: "them", text: tr("الطلبات واقفة لحد ما يرفع المطلوب") };
      if (n?.criminal_waived_until && !fish) return { who: "wait", text: tr("الفيش متأجل لحد {criminal_waived_until}", { criminal_waived_until: n.criminal_waived_until }) };
      return { who: "none", text: tr("شغال##active") };
    }
    default: return { who: "none", text: a.reject_reason || tr("اترفض") };
  }
}
const isOpen = (s: Session) => !s.cancelled_at && new Date(s.starts_at).getTime() > Date.now() + 2 * 3600000;

const FILTERS: { key: string; label: string; stages: string[] }[] = [
  { key: "todo", label: "عليك دلوقتي", stages: [] },
  { key: "s1", label: "2. الإنترفيو", stages: ["screening", "interview"] },
  { key: "s2", label: "3. الأورينتيشن", stages: ["orientation"] },
  { key: "s3", label: "4. الورق والعقد", stages: ["documents"] },
  { key: "s4", label: "5. اتفعلوا", stages: ["accepted"] },
  { key: "out", label: "ماكملوش", stages: ["applied", "rejected"] },
];
const EMPTY: Record<string, string> = {
  todo: "مفيش حاجة مستنياك دلوقتي ✓", s1: "مفيش حد في خطوة الإنترفيو", s2: "مفيش حد في خطوة الأورينتيشن", s3: "مفيش حد بيجهّز ورقه", s4: "لسه مفيش حد اتفعل", out: "مفيش حد هنا",
};

/** Hiring: everyone by step, whose turn it is, and the one button that moves them forward */
export default function HiringBoard() {
  const { t: say, all } = useT();
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Applicant[] | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [view, setView] = useState<"people" | "sessions" | "settings" | "sources">("people");
  const [tab, setTab] = useState("todo");
  const [sel, setSel] = useState<string | null>(null);
  const [find, setFind] = useState("");
  const [msg, setMsg] = useState<Msg>(null);

  const load = useCallback(async () => {
    const [a, s] = await Promise.all([
      supabase.from("applicants").select("*, nurses(docs_status, contract_accepted_at, criminal_waived_until, nurse_documents(kind, verified))").order("created_at", { ascending: false }).limit(500),
      supabase.from("orientation_sessions").select("id, starts_at, minutes, mode, place, capacity, cancelled_at").order("starts_at", { ascending: false }).limit(200),
    ]);
    const error = a.error || s.error;
    if (error) setMsg({ kind: "danger", text: errorText(error) });
    if (!a.error) setRows((a.data as unknown as Applicant[]) || []);
    if (!s.error) setSessions((s.data as Session[]) || []);
  }, [supabase]);
  useEffect(() => {
    load();
    supabase.from("zones").select("id, name_ar").eq("active", true).order("id").then(({ data }: { data: Zone[] | null }) => setZones(data || []));
    const ch = supabase.channel("hiring").on("postgres_changes", { event: "*", schema: "public", table: "applicants" }, () => load()).subscribe();
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => { supabase.removeChannel(ch); window.removeEventListener("focus", onFocus); };
  }, [supabase, load]);

  const everyone = useMemo(() => (rows || []).map((a) => ({ a, next: nextFor(a, sessions) })), [rows, sessions]);
  const inFilter = (key: string) => (key === "todo" ? everyone.filter((x) => x.next.who === "us") : everyone.filter((x) => all(FILTERS).find((f) => f.key === key)!.stages.includes(x.a.stage)));
  const q = find.trim();
  const list = (q ? everyone.filter((x) => x.a.full_name.includes(q) || x.a.phone.includes(q)) : inFilter(tab))
    .sort((x, y) => Number(y.next.who === "us") - Number(x.next.who === "us") || x.a.stage_since.localeCompare(y.a.stage_since));
  const selected = everyone.find((x) => x.a.id === sel) || null;
  const joinUrl = `${SITE_URL}/join`;
  // on a phone the details sit under the list: bring them into view
  useEffect(() => { if (sel && window.innerWidth <= 1100) document.getElementById("hr-detail")?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [sel]);
  const open = (id: string) => { setView("people"); setSel(id); };

  return (
    <>
      <div className="page-head">
        <div><h1>{say("التوظيف")}</h1><div className="muted small">{say("كل متقدم واقف في أنهي خطوة، والدور على مين")}</div></div>
        <div className="row">
          <button className="btn btn-sm" onClick={() => { navigator.clipboard.writeText(joinUrl); setMsg({ kind: "success", text: say("لينك التقديم اتنسخ: ") + joinUrl }); }}>{say("انسخ لينك التقديم")}</button>
          {([["people", say("المتقدمين")], ["sessions", say("مواعيد الأورينتيشن")], ["settings", say("مواعيد الإنترفيو")], ["sources", say("بييجوا منين")]] as const).map(([k, l]) => (
            <button key={k} aria-pressed={view === k} className={"btn btn-sm" + (view === k ? " btn-primary" : "")} onClick={() => setView(k)}>{l}</button>
          ))}
        </div>
      </div>
      {msg && <div className={"alert alert-" + msg.kind} style={{ marginBottom: 10 }}>{msg.text}</div>}
      {view === "sources" && <HiringSources />}
      {view === "settings" && <InterviewSettings />}
      {view === "sessions" && <OrientationSessions sessions={sessions} people={rows || []} onChanged={load} onOpen={open} />}
      {view === "people" && (
        <>
          <div className="hr-steps">
            {all(FILTERS).map((f) => {
              const inside = inFilter(f.key); const due = inside.filter((x) => x.next.who === "us").length;
              return (
                <button key={f.key} aria-pressed={!q && tab === f.key} className={"hr-step" + (!q && tab === f.key ? " on" : "")} onClick={() => { setTab(f.key); setFind(""); setSel(null); }}>
                  <span className="small">{f.label}</span><b>{inside.length}</b>
                  <span className="small muted">{f.key === "todo" ? say("محتاجين حركة منك") : due > 0 ? <span className="due">{say("{due} عليك", { due })}</span> : say("مفيش عليك حاجة")}</span>
                </button>
              );
            })}
          </div>
          <div className="board">
            <div className="req-list">
              <input className="input" value={find} onChange={(e) => setFind(e.target.value)} placeholder={say("دوّر بالاسم أو الموبايل")} aria-label={say("دوّر بالاسم أو الموبايل")} />
              {rows === null && <div className="card empty">{say("بيحمّل...")}</div>}
              {rows !== null && list.length === 0 && <div className="card empty">{q ? say("مفيش حد بالاسم أو الرقم ده") : all(EMPTY)[tab]}</div>}
              {list.map(({ a, next }) => (
                <div key={a.id} className={"card req-item" + (sel === a.id ? " selected" : "")} role="button" tabIndex={0} onClick={() => setSel(a.id)} onKeyDown={(e) => { if (e.key === "Enter") setSel(a.id); }}>
                  <div>
                    <div className="row"><span className="title">{a.full_name}</span><span className="chip">{all(CATEGORY_SHORT)[a.category || ""] || "—"}</span></div>
                    <div className="muted small"><span className="ltr">{a.phone}</span> · {say(a.district) || "—"}{a.experience_years != null ? say(" · خبرة {experience_years} سنة", { experience_years: a.experience_years }) : ""}</div>
                    <div className={"hr-next " + next.who}>{next.who === "us" ? say("عليك: ") : next.who === "them" ? say("مستنيينه ") : ""}{next.text}</div>
                  </div>
                  <div className="small muted" style={{ textAlign: "end" }}>
                    {STEP_OF[a.stage] >= 0 && <div>{a.stage === "accepted" ? say("متفعل") : all(STEPS)[STEP_OF[a.stage]].title}</div>}
                    <div>{daysText(daysIn(a))}</div>
                  </div>
                </div>
              ))}
            </div>
            <div id="hr-detail" style={{ scrollMarginTop: 64 }}>
              {selected
                ? <ApplicantDetail key={selected.a.id} a={selected.a} next={selected.next} session={sessions.find((s) => s.id === selected.a.orientation_id) || null} zones={zones} onChanged={load} onSessions={() => setView("sessions")} />
                : <div className="card empty">{say("اختار حد من القايمة عشان تشوف بياناته والخطوة الجاية.")}</div>}
            </div>
          </div>
        </>
      )}
    </>
  );
}

function ApplicantDetail({ a, next, session, zones, onChanged, onSessions }: { a: Applicant; next: Next; session: Session | null; zones: Zone[]; onChanged: () => void; onSessions: () => void }) {
  const { t: say, all } = useT();
  const supabase = supabaseBrowser();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [reviewing, setReviewing] = useState(false);
  const [account, setAccount] = useState<{ phone: string; password: string } | null>(null);
  const link = `${SITE_URL}/join/${a.token}`;
  const first = a.full_name.split(" ")[0];
  const step = STEP_OF[a.stage];
  const n = a.nurses;
  const fish = docOf(a, "criminal_record");

  async function run(fn: () => PromiseLike<{ error: unknown }>, ok: string) {
    setBusy(true); setMsg(null);
    const { error } = await fn();
    setBusy(false);
    if (error) setMsg({ kind: "danger", text: errorText(error) }); else { setMsg({ kind: "success", text: ok }); onChanged(); }
    return !error;
  }
  async function makeAccount() {
    setBusy(true); setMsg(null);
    try {
      const res = await fetch("/api/admin/nurses", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ full_name: a.full_name, phone: a.phone, gender: a.gender, category: a.category || "aide", zone_ids: a.zone_ids, applicant_id: a.id }) });
      const j = await res.json();
      if (!res.ok) setMsg({ kind: "danger", text: errorText(j.error || say("حصلت مشكلة في عمل الحساب، جرّب تاني")) });
      else { setAccount({ phone: j.phone, password: j.password }); setMsg({ kind: "success", text: say("الحساب جاهز. ابعتله بيانات الدخول دلوقتي.") }); }
    } catch (e) { setMsg({ kind: "danger", text: errorText(e) }); }
    setBusy(false); onChanged();
  }
  const passOrientation = async (note: string) => {
    if (await run(() => supabase.rpc("decide_orientation", { p_applicant: a.id, p_result: "pass", p_note: note || null }), say("عدّى الأورينتيشن."))) await makeAccount();
  };
  const accountText = account ? inArabic("أهلاً {first} 👋 أهلاً بيك في فريق {brand} 💚\nادخل على التطبيق: {NURSE_URL}/nurse\nرقمك: {phone}\nالباسورد: {password}\n\nفاضل عليك حاجتين من التطبيق: ترفع ورقك والفيش، وتوافق على عقد العمل الحر. أول ما نراجعهم حسابك بيتفعل.", { first, NURSE_URL, phone: account.phone, password: account.password }) : "";
  const remind = (text: string, label: string) => <a className="btn" target="_blank" rel="noreferrer" href={waLink(a.phone, inArabic("أهلاً {first} 👋 معاك {brand}. {text}", { first, text })) || "#"}>{label}</a>;
  const waive = (
    <button className="btn btn-sm" disabled={busy} onClick={() => run(() => supabase.rpc("waive_criminal_record", { p_nurse: a.nurse_id, p_days: 30 }), say("الفيش اتأجل 30 يوم. هيوصله تذكير قبلها، ولو المدة خلصت الطلبات الجديدة هتقف عنه."))}>
      {n?.criminal_waived_until ? say("مدّ تأجيل الفيش 30 يوم من النهارده") : say("أجّل الفيش 30 يوم")}</button>
  );

  return (
    <div className="card card-pad detail">
      {reviewing && a.nurse_id && <DocsReview nurseId={a.nurse_id} onClose={() => { setReviewing(false); onChanged(); }} onDone={onChanged} />}
      <h2>{a.full_name}</h2>
      {step >= 0 && (
        <div className="hr-bar">
          {all(STEPS).map((s, i) => <span key={s.title} className={i < step ? "done" : i === step ? "now" : ""}>{s.title}</span>)}
        </div>
      )}
      {msg && <div className={"alert alert-" + msg.kind} role="status" style={{ marginTop: 10 }}>{msg.text}</div>}
      {account && (
        <div className="alert alert-success stack" style={{ marginTop: 10 }}>
          <div>{say("الباسورد:")}{" "}<b className="ltr">{account.password}</b>{" "}{say("(بيظهر مرة واحدة)")}</div>
          <a className="btn btn-primary" target="_blank" rel="noreferrer" href={waLink(a.phone, accountText) || "#"}>{say("ابعتله بيانات الدخول على واتساب")}</a>
        </div>
      )}

      <div className="stack" style={{ marginTop: 14 }}>
        <h3>{next.who === "us" ? say("عليك: ") : next.who === "them" ? say("مستنيينه ") : ""}{next.text}</h3>

        {a.stage === "applied" && (
          <>
            <div className="small">{say("الفرز التلقائي وقفه. لو شايفه مناسب عدّيه، وهيوصله لينك يختار ميعاد.")}</div>
            <button className="btn btn-primary" disabled={busy} onClick={() => run(() => supabase.rpc("move_applicant", { p_applicant: a.id, p_stage: "screening" }), say("اتعدّى ووصله لينك اختيار الميعاد."))}>{say("عدّيه للإنترفيو")}</button>
          </>
        )}
        {a.stage === "screening" && remind(inArabic("تقديمك اتقبل مبدئياً، فاضل تختار ميعاد الإنترفيو من هنا: {link}", { link }), say("فكّره على واتساب"))}
        {a.stage === "interview" && (a.meet_link
          ? <a className="btn" href={a.meet_link} target="_blank" rel="noreferrer">{say("ادخل الإنترفيو (Meet)")}</a>
          : <div className="small muted">{say("لينك Meet بيتجهز على الكاليندر.")}</div>)}
        {["screening", "interview"].includes(a.stage) && <InterviewSheet a={a} busy={busy} run={run} />}

        {a.stage === "orientation" && !session && (
          <>
            {a.orientation_missed > 0 && <div className="small">{say("غاب {x} قبل كده.", { x: a.orientation_missed === 1 ? say("مرة") : a.orientation_missed === 2 ? say("مرتين") : say("{orientation_missed} مرات", { orientation_missed: a.orientation_missed }) })}</div>}
            {a.orientation_note && <div className="small">{say("ملاحظة: {orientation_note}", { orientation_note: a.orientation_note })}</div>}
            <div className="row">
              {remind(inArabic("عدّيت الإنترفيو، فاضل تختار ميعاد الأورينتيشن من هنا: {link}", { link }), say("ابعتله لينك الاختيار"))}
              <button className="btn" onClick={onSessions}>{say("مواعيد الأورينتيشن")}</button>
            </div>
          </>
        )}
        {a.stage === "orientation" && session && <div className="small">{session.mode === "online" ? say("أونلاين") : say("حضور")} · {durationText(session.minutes)} · {session.place}</div>}
        {a.stage === "orientation" && <OrientationResult a={a} busy={busy} booked={!!session} run={run} onPass={passOrientation} />}

        {a.stage === "documents" && !a.nurse_id && (
          <>
            <div className="small">{say("عدّى الأورينتيشن. الحساب بيخليه يرفع ورقه والفيش ويوافق على العقد من التطبيق.")}</div>
            <button className="btn btn-primary" disabled={busy} onClick={makeAccount}>{say("اعمله حساب على التطبيق")}</button>
          </>
        )}
        {["documents", "accepted"].includes(a.stage) && a.nurse_id && (
          <>
            <ul className="ob-list">
              <li className={n?.docs_status === "approved" ? "ok" : ""}>{say("الورق: {x}", { x: { missing: say("لسه ماتبعتش"), pending: say("مستني مراجعتك"), approved: say("اتقبل"), rejected: say("رجعله يعدّله") }[n?.docs_status || "missing"] })}</li>
              <li className={fish ? "ok" : ""}>{say("الفيش: {x}", { x: fish ? say("مرفوع") : n?.criminal_waived_until ? say("متأجل لحد {criminal_waived_until}", { criminal_waived_until: n.criminal_waived_until }) : say("لسه مارفعهوش") })}</li>
              <li className={n?.contract_accepted_at ? "ok" : ""}>{say("العقد: {x}", { x: n?.contract_accepted_at ? say("وافق عليه") : say("لسه ماوافقش") })}</li>
            </ul>
            <div className="row">
              <button className={"btn" + (next.who === "us" && next.text.startsWith("راجع") ? " btn-primary" : "")} onClick={() => setReviewing(true)}>{n?.docs_status === "pending" || (fish && !fish.verified) ? say("راجع الورق") : say("افتح الورق")}</button>
              {a.stage === "documents" && ["missing", "rejected"].includes(n?.docs_status || "") && remind(inArabic("فاضل ترفع ورقك والفيش من التطبيق وتبعتهم للمراجعة: {NURSE_URL}/nurse", { NURSE_URL }), say("فكّره بالورق"))}
              {a.stage === "documents" && n?.docs_status === "approved" && !n.contract_accepted_at && remind(inArabic("ورقك اتقبل، فاضل توافق على عقد العمل الحر من التطبيق عشان حسابك يتفعل: {NURSE_URL}/nurse/contract", { NURSE_URL }), say("فكّره بالعقد"))}
              {!fish && waive}
            </div>
            {a.stage === "documents" && <div className="small muted">{say("أول ما الورق يتقبل والعقد يتوافق عليه، الحساب بيتفعل لوحده ويوصله رسالة.")}</div>}
          </>
        )}
      </div>

      <div className="divider" />
      <dl className="kv">
        <dt>{say("الموبايل")}</dt><dd><a className="ltr" href={`tel:${a.phone}`}>{a.phone}</a> · <a href={waLink(a.phone) || "#"} target="_blank" rel="noreferrer">{say("واتساب")}</a></dd>
        {a.email && <><dt>{say("الإيميل")}</dt><dd className="ltr">{a.email}</dd></>}
        <dt>{say("الفئة")}</dt><dd>{all(CATEGORY_SHORT)[a.category || ""] || "—"}{a.gender ? ` · ${a.gender === "female" ? say("أنثى") : say("ذكر")}` : ""}</dd>
        <dt>{say("الخبرة")}</dt><dd>{a.experience_years != null ? say("{experience_years} سنة", { experience_years: a.experience_years }) : "—"}</dd>
        {a.skills?.length > 0 && <><dt>{say("المهارات")}</dt><dd>{all(a.skills).join(say("، "))}</dd></>}
        <dt>{say("المناطق")}</dt><dd>{say("{x} · ساكن {x2}", { x: a.zone_ids.map((z) => say(zones.find((x) => x.id === z)?.name_ar)).filter(Boolean).join(say("، ")) || "—", x2: say(a.district) || "—" })}</dd>
        {a.days_note && <><dt>{say("المواعيد")}</dt><dd>{a.days_note}</dd></>}
        <dt>{say("قال إن معاه")}</dt><dd>{[a.has_license && say("ترخيص"), a.has_syndicate && say("كارنيه نقابة"), a.has_criminal_record && say("فيش")].filter(Boolean).join(say("، ")) || "—"}</dd>
        {a.source && <><dt>{say("جه منين")}</dt><dd>{sourceText(a.source)}</dd></>}
        <dt>{say("قدّم")}</dt><dd>{dateTime(a.created_at)}</dd>
        {a.score != null && <><dt>{say("الإنترفيو")}</dt><dd>{say("{score} من 100", { score: a.score })}</dd></>}
        {a.notes && <><dt>{say("ملاحظات")}</dt><dd>{a.notes}</dd></>}
        {a.activated_at && <><dt>{say("اتفعل")}</dt><dd>{dateTime(a.activated_at)}</dd></>}
      </dl>
    </div>
  );
}

type Run = (fn: () => PromiseLike<{ error: unknown }>, ok: string) => Promise<boolean>;

/** The same questions for everyone, scored during the call; the total suggests, the person decides */
function InterviewSheet({ a, busy, run }: { a: Applicant; busy: boolean; run: Run }) {
  const { t: say, all } = useT();
  const supabase = supabaseBrowser();
  const [scores, setScores] = useState<Record<string, number>>(a.interview_scores || {});
  const [notes, setNotes] = useState(a.notes || "");
  const [reason, setReason] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const r = interviewResult(scores);
  const any = Object.keys(scores).length > 0;
  const decide = (pass: boolean) => run(async () => {
    if (any) {
      const { error } = await supabase.from("applicants").update({ interview_scores: scores }).eq("id", a.id);
      if (error) return { error };
    }
    return supabase.rpc("decide_applicant", { p_applicant: a.id, p_pass: pass, p_note: (pass ? notes : reason) || null, p_score: any ? r.total : null });
  }, pass ? say("اتقبل في الإنترفيو. وصلته رسالة يختار ميعاد الأورينتيشن ويجهّز الفيش.") : say("اترفض ووصلته رسالة محترمة."));

  return (
    <details open={a.stage === "interview"}>
      <summary style={{ cursor: "pointer", fontWeight: 700 }}>{say("ورقة الإنترفيو")}</summary>
      {all(INTERVIEW_QUESTIONS).map((x) => (
        <div key={x.key} className="hr-q">
          <div className="row-between"><b>{x.q}</b><span className="small muted nowrap">{say("{points} درجة", { points: x.points })}</span></div>
          <div className="small muted">{say("بندور على: {look}{x}", { look: x.look, x: x.must ? say(" (لو غلط يترفض)") : "" })}</div>
          <div className="seg3">
            {([[say("تمام"), 1], [say("نص نص"), 0.5], [say("لأ"), 0]] as const).map(([l, f]) => {
              const v = Math.floor(x.points * f);
              return <button key={l} type="button" aria-pressed={scores[x.key] === v} className={"btn btn-sm" + (scores[x.key] === v ? " btn-primary" : "")} onClick={() => setScores({ ...scores, [x.key]: v })}>{l}</button>;
            })}
          </div>
        </div>
      ))}
      <div className="stack" style={{ marginTop: 12 }}>
        {any && (
          <div className={"alert " + (!r.done ? "alert-info" : r.pass ? "alert-success" : "alert-warning")}>
            <b>{say("{total} من 100.", { total: r.total })}</b> {!r.done ? say("كمّل باقي الأسئلة.") : r.failedMust.length ? say("غلط في سؤال أساسي، المقترح: يترفض.") : r.pass ? say("المقترح: يتقبل.") : say("أقل من {PASS_SCORE}، المقترح: يترفض.", { PASS_SCORE })}
          </div>
        )}
        <div className="field"><label>{say("ملاحظاتك (للإدارة بس)")}</label><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={say("أسلوبه، خبرته، الأيام اللي متاح فيها...")} /></div>
        <div className="grid-2">
          <button className="btn btn-primary" disabled={busy} onClick={() => decide(true)}>{say("اتقبل")}</button>
          <button className="btn btn-danger" disabled={busy} onClick={() => setRejecting((v) => !v)}>{say("ماتقبلش")}</button>
        </div>
        {rejecting && (
          <div className="stack" style={{ gap: 8 }}>
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={say("السبب (بيوصله في الرسالة)")} aria-label={say("سبب الرفض")} />
            <button className="btn btn-danger" disabled={busy || !reason.trim()} onClick={() => decide(false)}>{say("أكّد الرفض وابعتله")}</button>
          </div>
        )}
      </div>
    </details>
  );
}

function OrientationResult({ a, busy, booked, run, onPass }: { a: Applicant; busy: boolean; booked: boolean; run: Run; onPass: (note: string) => void }) {
  const { t: say } = useT();
  const supabase = supabaseBrowser();
  const [note, setNote] = useState("");
  const [ask, setAsk] = useState<"repeat" | "reject" | null>(null);
  const decide = (result: string, ok: string) => run(() => supabase.rpc("decide_orientation", { p_applicant: a.id, p_result: result, p_note: note || null }), ok);
  return (
    <details open={booked}>
      <summary style={{ cursor: "pointer", fontWeight: 700 }}>{say("نتيجة الأورينتيشن")}</summary>
      <div className="stack" style={{ marginTop: 10 }}>
        <button className="btn btn-primary" disabled={busy} onClick={() => onPass("")}>{say("اتقبل، واعمله حساب")}</button>
        <div className="grid-3">
          <button className="btn" disabled={busy || !booked} onClick={() => decide("absent", say("اتسجل إنه ماحضرش، ووصله لينك يختار ميعاد تاني."))}>{say("ماحضرش")}</button>
          <button className="btn" disabled={busy} aria-pressed={ask === "repeat"} onClick={() => setAsk(ask === "repeat" ? null : "repeat")}>{say("يعيده")}</button>
          <button className="btn btn-danger" disabled={busy} aria-pressed={ask === "reject"} onClick={() => setAsk(ask === "reject" ? null : "reject")}>{say("ماتقبلش")}</button>
        </div>
        {ask && (
          <div className="stack" style={{ gap: 8 }}>
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={ask === "repeat" ? say("يراجع إيه؟ (بيوصله في الرسالة)") : say("السبب (بيوصله في الرسالة)")} aria-label={say("ملاحظة")} />
            <button className={"btn" + (ask === "reject" ? " btn-danger" : " btn-primary")} disabled={busy || !note.trim()}
              onClick={() => decide(ask, ask === "repeat" ? say("وصلته رسالة يختار ميعاد تاني.") : say("اترفض ووصلته رسالة محترمة."))}>{ask === "repeat" ? say("أكّد وابعتله") : say("أكّد الرفض وابعتله")}</button>
          </div>
        )}
      </div>
    </details>
  );
}

/** Sessions the applicants choose from, with who is coming */
function OrientationSessions({ sessions, people, onChanged, onOpen }: { sessions: Session[]; people: Applicant[]; onChanged: () => void; onOpen: (id: string) => void }) {
  const { t: say, all } = useT();
  const supabase = supabaseBrowser();
  const [f, setF] = useState({ day: "", time: "19:00", mode: "online", place: "", minutes: "120", capacity: "10" });
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const booked = (s: Session) => people.filter((p) => p.orientation_id === s.id);
  const live = sessions.filter((s) => !s.cancelled_at);
  const coming = live.filter((s) => !past(s.starts_at, s.minutes)).sort((x, y) => x.starts_at.localeCompare(y.starts_at));
  const waitingResult = live.filter((s) => past(s.starts_at, s.minutes) && booked(s).some((p) => p.stage === "orientation"));
  const choosing = people.filter((p) => p.stage === "orientation" && !p.orientation_id).length;

  async function add(e: React.FormEvent) {
    e.preventDefault(); setMsg(null);
    const starts_at = cairoLocalToIso(`${f.day}T${f.time}`);
    if (new Date(starts_at).getTime() < Date.now() + 2 * 3600000) { setMsg({ kind: "danger", text: say("اختار ميعاد بعد ساعتين من دلوقتي على الأقل") }); return; }
    if (f.mode === "online" && !/^https?:\/\/\S+$/i.test(f.place.trim())) { setMsg({ kind: "danger", text: say("حط لينك الاجتماع كامل، ويبدأ بـ https") }); return; }
    setBusy(true);
    const { error } = await supabase.from("orientation_sessions").insert({ starts_at, mode: f.mode, place: f.place.trim(), minutes: Number(f.minutes), capacity: Number(f.capacity) });
    setBusy(false);
    if (error) { setMsg({ kind: "danger", text: errorText(error) }); return; }
    setMsg({ kind: "success", text: say("الميعاد اتفتح، وبيظهر للي عدّوا الإنترفيو على طول.") }); setF({ ...f, day: "" }); onChanged();
  }
  async function cancel(s: Session) {
    setBusy(true);
    const { data, error } = await supabase.rpc("cancel_orientation", { p_session: s.id });
    setBusy(false); setCancelling(null);
    setMsg(error ? { kind: "danger", text: errorText(error) } : { kind: "success", text: Number(data) > 0 ? say("الميعاد اتلغى، واللي حاجزين وصلتهم رسالة يختاروا غيره.") : say("الميعاد اتلغى.") });
    onChanged();
  }
  const card = (s: Session) => (
    <div key={s.id} className="card card-pad stack" style={{ gap: 8 }}>
      <div className="row-between"><b>{dateTime(s.starts_at)}</b><span className="chip">{say("{length} من {capacity}", { length: booked(s).length, capacity: s.capacity })}</span></div>
      <div className="small muted" style={{ overflowWrap: "anywhere" }}>{s.mode === "online" ? say("أونلاين") : say("حضور")} · {durationText(s.minutes)} · {s.place}</div>
      <div className="row">{booked(s).map((p) => <button key={p.id} className="btn btn-sm" onClick={() => onOpen(p.id)}>{p.full_name}</button>)}{booked(s).length === 0 && <span className="small muted">{say("لسه محدش حجز")}</span>}</div>
      {!past(s.starts_at) && (cancelling === s.id
        ? <div className="row"><span className="small">{booked(s).length ? say("اللي حاجزين هتوصلهم رسالة إلغاء.") : say("الميعاد هيختفي.")}</span><button className="btn btn-sm btn-danger" disabled={busy} onClick={() => cancel(s)}>{say("أكّد الإلغاء")}</button><button className="btn btn-sm" onClick={() => setCancelling(null)}>{say("رجوع")}</button></div>
        : <button className="btn btn-ghost btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => setCancelling(s.id)}>{say("الغي الميعاد")}</button>)}
    </div>
  );
  return (
    <div className="board">
      <div className="stack">
        {msg && <div className={"alert alert-" + msg.kind}>{msg.text}</div>}
        {waitingResult.length > 0 && <><h2>{say("مستنية تسجّل النتيجة")}</h2>{waitingResult.map(card)}</>}
        <h2>{say("المواعيد الجاية")}</h2>
        {choosing > 0 && <div className="alert alert-info small">{say("{x} الإنترفيو ولسه بيختار ميعاد.", { x: choosing === 1 ? say("فيه واحد عدّى") : say("فيه {choosing} عدّوا", { choosing }) })}</div>}
        {coming.length === 0 && <div className="card empty">{say("مفيش مواعيد مفتوحة. افتح ميعاد عشان اللي عدّوا الإنترفيو يحجزوا.")}</div>}
        {coming.map(card)}
      </div>
      <div className="stack">
        <form className="card card-pad stack" onSubmit={add}>
          <h2>{say("افتح ميعاد جديد")}</h2>
          <div className="grid-2">
            <div className="field"><label htmlFor="o-day">{say("اليوم")}</label><input id="o-day" className="input" type="date" required value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} /></div>
            <div className="field"><label htmlFor="o-time">{say("الساعة")}</label><input id="o-time" className="input" type="time" required value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></div>
          </div>
          <div className="grid-2">
            {([["online", say("أونلاين")], ["in_person", say("حضور")]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={f.mode === k} className={"btn" + (f.mode === k ? " btn-primary" : "")} onClick={() => setF({ ...f, mode: k, place: "" })}>{l}</button>)}
          </div>
          <div className="field"><label htmlFor="o-place">{f.mode === "online" ? say("لينك الاجتماع") : say("العنوان، أو لينك المكان على الخريطة")}</label>
            <input id="o-place" className={"input" + (f.mode === "online" ? " ltr" : "")} style={{ display: "block" }} required value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} placeholder={f.mode === "online" ? "https://meet.google.com/..." : ""} /></div>
          <div className="grid-2">
            <div className="field"><label htmlFor="o-min">{say("المدة (دقيقة)")}</label><input id="o-min" className="input" type="number" min={15} max={600} step={15} required value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} /></div>
            <div className="field"><label htmlFor="o-cap">{say("عدد الأماكن")}</label><input id="o-cap" className="input" type="number" min={1} max={200} required value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value })} /></div>
          </div>
          <button className="btn btn-primary" disabled={busy}>{say("افتح الميعاد")}</button>
        </form>
        <div className="card card-pad">
          <b>{say("بنشرح إيه في الأورينتيشن")}</b>
          <ul className="ob-list small" style={{ marginTop: 8 }}>{all(ORIENTATION_TOPICS).map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
      </div>
    </div>
  );
}

function InterviewSettings() {
  const { t: say, all } = useT();
  const supabase = supabaseBrowser();
  const KEYS = ["interview_days", "interview_from", "interview_to", "interview_minutes", "interviewer_name", "interviewer_email", "interviewer_whatsapp"];
  const [c, setC] = useState<Record<string, unknown>>({});
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);
  useEffect(() => {
    supabase.from("settings").select("key, value").in("key", KEYS).then(({ data }: { data: { key: string; value: unknown }[] | null }) =>
      setC(Object.fromEntries((data || []).map((x) => [x.key, x.value]))));
  }, [supabase]); // eslint-disable-line react-hooks/exhaustive-deps
  const days = (c.interview_days as number[]) || [];
  const set = (k: string, v: unknown) => setC((x) => ({ ...x, [k]: v }));
  async function save() {
    const email = String(c.interviewer_email || "").trim();
    if (email && !/^\S+@\S+\.\S+$/.test(email)) { setMsg({ kind: "danger", text: say("الإيميل مش صحيح") }); return; }
    const { error } = await supabase.from("settings").upsert(KEYS.map((k) => ({ key: k, value: k === "interview_minutes" ? Number(c[k] || 20) : k === "interviewer_whatsapp" ? String(c[k] || "").replace(/[^0-9]/g, "") : c[k] ?? "" })));
    setMsg(error ? { kind: "danger", text: errorText(error) } : { kind: "success", text: say("اتحفظ. المواعيد الجديدة بتظهر للمتقدمين على طول.") });
  }
  return (
    <div className="card card-pad stack">
      <b>{say("مواعيد الإنترفيو")}</b>
      <div className="small muted">{say("المتقدم بيختار من المواعيد دي بس، والإنترفيو بيتحط على الكاليندر بلينك Meet ومحمد مدعو عليه.")}</div>
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        {all(DAYS).map((d, i) => (
          <button key={d} type="button" className={"btn btn-sm" + (days.includes(i) ? " btn-primary" : "")} onClick={() => set("interview_days", days.includes(i) ? days.filter((x) => x !== i) : [...days, i].sort())}>{d}</button>
        ))}
      </div>
      <div className="grid-3">
        <div className="field"><label>{say("من الساعة")}</label><input className="input" type="time" value={String(c.interview_from || "19:00")} onChange={(e) => set("interview_from", e.target.value)} /></div>
        <div className="field"><label>{say("لحد الساعة")}</label><input className="input" type="time" value={String(c.interview_to || "22:00")} onChange={(e) => set("interview_to", e.target.value)} /></div>
        <div className="field"><label>{say("مدة الإنترفيو (دقيقة)")}</label><input className="input" type="number" min={10} max={60} step={5} value={String(c.interview_minutes ?? 20)} onChange={(e) => set("interview_minutes", e.target.value)} /></div>
      </div>
      <div className="grid-3">
        <div className="field"><label>{say("اللي بيعمل الإنترفيو")}</label><input className="input" value={String(c.interviewer_name || "")} onChange={(e) => set("interviewer_name", e.target.value)} /></div>
        <div className="field"><label>{say("إيميله (جوجل كاليندر)")}</label><input className="input ltr" style={{ display: "block" }} value={String(c.interviewer_email || "")} onChange={(e) => set("interviewer_email", e.target.value)} placeholder="name@gmail.com" /></div>
        <div className="field"><label>{say("واتسابه (للتذكير)")}</label><input className="input ltr" style={{ display: "block" }} value={String(c.interviewer_whatsapp || "")} onChange={(e) => set("interviewer_whatsapp", e.target.value)} placeholder="01xxxxxxxxx" /></div>
      </div>
      {!c.interviewer_email && <div className="alert alert-warning small">{say("حط إيميل محمد عشان الإنترفيوهات توصل على الكاليندر بتاعه.")}</div>}
      <button className="btn btn-primary" style={{ alignSelf: "flex-start" }} onClick={save}>{say("حفظ")}</button>
      {msg && <div className={"alert alert-" + msg.kind}>{msg.text}</div>}
    </div>
  );
}
