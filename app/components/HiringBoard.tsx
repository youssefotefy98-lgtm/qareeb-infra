"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { cairoLocalToIso, dateTime, durationText, errorText, waLink } from "@/lib/format";
import { CATEGORY_SHORT, INTERVIEW_QUESTIONS, ORIENTATION_TOPICS, PASS_SCORE, STEPS, STEP_OF, interviewResult } from "@/lib/hiring";
import { BRAND, NURSE_URL, SITE_URL } from "@/lib/site";
import DocsReview from "@/components/DocsReview";
import HiringSources from "@/components/HiringSources";
import { sourceText } from "@/lib/team";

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
const daysText = (d: number) => (d < 1 ? "من النهارده" : d === 1 ? "من يوم" : d === 2 ? "من يومين" : d <= 10 ? `من ${d} أيام` : `من ${d} يوم`);
const docOf = (a: Applicant, kind: string) => a.nurses?.nurse_documents?.find((d) => d.kind === kind);

/** The one thing that moves this person forward, and whose turn it is */
function nextFor(a: Applicant, sessions: Session[]): Next {
  const n = a.nurses;
  switch (a.stage) {
    case "applied": return { who: "none", text: a.screen_note || "ماعدّاش الفرز" };
    case "screening": return daysIn(a) >= 2 ? { who: "us", text: "ماحجزش إنترفيو، فكّره" } : { who: "them", text: "بيختار ميعاد الإنترفيو" };
    case "interview": return a.interview_at && past(a.interview_at) ? { who: "us", text: "سجّل نتيجة الإنترفيو" } : { who: "wait", text: `إنترفيو ${dateTime(a.interview_at)}` };
    case "orientation": {
      const s = sessions.find((x) => x.id === a.orientation_id);
      if (s) return past(s.starts_at) ? { who: "us", text: "سجّل نتيجة الأورينتيشن" } : { who: "wait", text: `أورينتيشن ${dateTime(s.starts_at)}` };
      if (!sessions.some((x) => isOpen(x))) return { who: "us", text: "افتح ميعاد أورينتيشن" };
      return daysIn(a) >= 2 ? { who: "us", text: "ماحجزش أورينتيشن، فكّره" } : { who: "them", text: "بيختار ميعاد الأورينتيشن" };
    }
    case "documents":
      if (!a.nurse_id) return { who: "us", text: "اعمله حساب على التطبيق" };
      if (n?.docs_status === "pending") return { who: "us", text: "راجع ورقه" };
      if (n?.docs_status === "approved") return { who: "them", text: "يوافق على العقد" };
      return daysIn(a) >= 5 ? { who: "us", text: "مارفعش ورقه، فكّره" } : { who: "them", text: n?.docs_status === "rejected" ? "يعدّل ورقه" : "يرفع ورقه والفيش" };
    case "accepted": {
      const fish = docOf(a, "criminal_record");
      if (n?.criminal_waived_until && fish && !fish.verified) return { who: "us", text: "راجع الفيش اللي رفعه" };
      if (n?.docs_status === "rejected") return { who: "them", text: "الطلبات واقفة لحد ما يرفع المطلوب" };
      if (n?.criminal_waived_until && !fish) return { who: "wait", text: `الفيش متأجل لحد ${n.criminal_waived_until}` };
      return { who: "none", text: "شغال" };
    }
    default: return { who: "none", text: a.reject_reason || "اترفض" };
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

  const all = useMemo(() => (rows || []).map((a) => ({ a, next: nextFor(a, sessions) })), [rows, sessions]);
  const inFilter = (key: string) => (key === "todo" ? all.filter((x) => x.next.who === "us") : all.filter((x) => FILTERS.find((f) => f.key === key)!.stages.includes(x.a.stage)));
  const q = find.trim();
  const list = (q ? all.filter((x) => x.a.full_name.includes(q) || x.a.phone.includes(q)) : inFilter(tab))
    .sort((x, y) => Number(y.next.who === "us") - Number(x.next.who === "us") || x.a.stage_since.localeCompare(y.a.stage_since));
  const selected = all.find((x) => x.a.id === sel) || null;
  const joinUrl = `${SITE_URL}/join`;
  // on a phone the details sit under the list: bring them into view
  useEffect(() => { if (sel && window.innerWidth <= 1100) document.getElementById("hr-detail")?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [sel]);
  const open = (id: string) => { setView("people"); setSel(id); };

  return (
    <>
      <div className="page-head">
        <div><h1>التوظيف</h1><div className="muted small">كل متقدم واقف في أنهي خطوة، والدور على مين</div></div>
        <div className="row">
          <button className="btn btn-sm" onClick={() => { navigator.clipboard.writeText(joinUrl); setMsg({ kind: "success", text: "لينك التقديم اتنسخ: " + joinUrl }); }}>انسخ لينك التقديم</button>
          {([["people", "المتقدمين"], ["sessions", "مواعيد الأورينتيشن"], ["settings", "مواعيد الإنترفيو"], ["sources", "بييجوا منين"]] as const).map(([k, l]) => (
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
            {FILTERS.map((f) => {
              const inside = inFilter(f.key); const due = inside.filter((x) => x.next.who === "us").length;
              return (
                <button key={f.key} aria-pressed={!q && tab === f.key} className={"hr-step" + (!q && tab === f.key ? " on" : "")} onClick={() => { setTab(f.key); setFind(""); setSel(null); }}>
                  <span className="small">{f.label}</span><b>{inside.length}</b>
                  <span className="small muted">{f.key === "todo" ? "محتاجين حركة منك" : due > 0 ? <span className="due">{due} عليك</span> : "مفيش عليك حاجة"}</span>
                </button>
              );
            })}
          </div>
          <div className="board">
            <div className="req-list">
              <input className="input" value={find} onChange={(e) => setFind(e.target.value)} placeholder="دوّر بالاسم أو الموبايل" aria-label="دوّر بالاسم أو الموبايل" />
              {rows === null && <div className="card empty">بيحمّل...</div>}
              {rows !== null && list.length === 0 && <div className="card empty">{q ? "مفيش حد بالاسم أو الرقم ده" : EMPTY[tab]}</div>}
              {list.map(({ a, next }) => (
                <div key={a.id} className={"card req-item" + (sel === a.id ? " selected" : "")} role="button" tabIndex={0} onClick={() => setSel(a.id)} onKeyDown={(e) => { if (e.key === "Enter") setSel(a.id); }}>
                  <div>
                    <div className="row"><span className="title">{a.full_name}</span><span className="chip">{CATEGORY_SHORT[a.category || ""] || "—"}</span></div>
                    <div className="muted small"><span className="ltr">{a.phone}</span> · {a.district || "—"}{a.experience_years != null ? ` · خبرة ${a.experience_years} سنة` : ""}</div>
                    <div className={"hr-next " + next.who}>{next.who === "us" ? "عليك: " : next.who === "them" ? "مستنيينه " : ""}{next.text}</div>
                  </div>
                  <div className="small muted" style={{ textAlign: "end" }}>
                    {STEP_OF[a.stage] >= 0 && <div>{a.stage === "accepted" ? "متفعل" : STEPS[STEP_OF[a.stage]].title}</div>}
                    <div>{daysText(daysIn(a))}</div>
                  </div>
                </div>
              ))}
            </div>
            <div id="hr-detail" style={{ scrollMarginTop: 64 }}>
              {selected
                ? <ApplicantDetail key={selected.a.id} a={selected.a} next={selected.next} session={sessions.find((s) => s.id === selected.a.orientation_id) || null} zones={zones} onChanged={load} onSessions={() => setView("sessions")} />
                : <div className="card empty">اختار حد من القايمة عشان تشوف بياناته والخطوة الجاية.</div>}
            </div>
          </div>
        </>
      )}
    </>
  );
}

function ApplicantDetail({ a, next, session, zones, onChanged, onSessions }: { a: Applicant; next: Next; session: Session | null; zones: Zone[]; onChanged: () => void; onSessions: () => void }) {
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
      if (!res.ok) setMsg({ kind: "danger", text: errorText(j.error || "حصلت مشكلة في عمل الحساب، جرّب تاني") });
      else { setAccount({ phone: j.phone, password: j.password }); setMsg({ kind: "success", text: "الحساب جاهز. ابعتله بيانات الدخول دلوقتي." }); }
    } catch (e) { setMsg({ kind: "danger", text: errorText(e) }); }
    setBusy(false); onChanged();
  }
  const passOrientation = async (note: string) => {
    if (await run(() => supabase.rpc("decide_orientation", { p_applicant: a.id, p_result: "pass", p_note: note || null }), "عدّى الأورينتيشن.")) await makeAccount();
  };
  const accountText = account ? `أهلاً ${first} 👋 أهلاً بيك في فريق ${BRAND.ar} 💚\nادخل على التطبيق: ${NURSE_URL}/nurse\nرقمك: ${account.phone}\nالباسورد: ${account.password}\n\nفاضل عليك حاجتين من التطبيق: ترفع ورقك والفيش، وتوافق على عقد العمل الحر. أول ما نراجعهم حسابك بيتفعل.` : "";
  const remind = (text: string, label: string) => <a className="btn" target="_blank" rel="noreferrer" href={waLink(a.phone, `أهلاً ${first} 👋 معاك ${BRAND.ar}. ${text}`) || "#"}>{label}</a>;
  const waive = (
    <button className="btn btn-sm" disabled={busy} onClick={() => run(() => supabase.rpc("waive_criminal_record", { p_nurse: a.nurse_id, p_days: 30 }), "الفيش اتأجل 30 يوم. هيوصله تذكير قبلها، ولو المدة خلصت الطلبات الجديدة هتقف عنه.")}>
      {n?.criminal_waived_until ? "مدّ تأجيل الفيش 30 يوم من النهارده" : "أجّل الفيش 30 يوم"}</button>
  );

  return (
    <div className="card card-pad detail">
      {reviewing && a.nurse_id && <DocsReview nurseId={a.nurse_id} onClose={() => { setReviewing(false); onChanged(); }} onDone={onChanged} />}
      <h2>{a.full_name}</h2>
      {step >= 0 && (
        <div className="hr-bar">
          {STEPS.map((s, i) => <span key={s.title} className={i < step ? "done" : i === step ? "now" : ""}>{s.title}</span>)}
        </div>
      )}
      {msg && <div className={"alert alert-" + msg.kind} role="status" style={{ marginTop: 10 }}>{msg.text}</div>}
      {account && (
        <div className="alert alert-success stack" style={{ marginTop: 10 }}>
          <div>الباسورد: <b className="ltr">{account.password}</b> (بيظهر مرة واحدة)</div>
          <a className="btn btn-primary" target="_blank" rel="noreferrer" href={waLink(a.phone, accountText) || "#"}>ابعتله بيانات الدخول على واتساب</a>
        </div>
      )}

      <div className="stack" style={{ marginTop: 14 }}>
        <h3>{next.who === "us" ? "عليك: " : next.who === "them" ? "مستنيينه " : ""}{next.text}</h3>

        {a.stage === "applied" && (
          <>
            <div className="small">الفرز التلقائي وقفه. لو شايفه مناسب عدّيه، وهيوصله لينك يختار ميعاد.</div>
            <button className="btn btn-primary" disabled={busy} onClick={() => run(() => supabase.rpc("move_applicant", { p_applicant: a.id, p_stage: "screening" }), "اتعدّى ووصله لينك اختيار الميعاد.")}>عدّيه للإنترفيو</button>
          </>
        )}
        {a.stage === "screening" && remind(`تقديمك اتقبل مبدئياً، فاضل تختار ميعاد الإنترفيو من هنا: ${link}`, "فكّره على واتساب")}
        {a.stage === "interview" && (a.meet_link
          ? <a className="btn" href={a.meet_link} target="_blank" rel="noreferrer">ادخل الإنترفيو (Meet)</a>
          : <div className="small muted">لينك Meet بيتجهز على الكاليندر.</div>)}
        {["screening", "interview"].includes(a.stage) && <InterviewSheet a={a} busy={busy} run={run} />}

        {a.stage === "orientation" && !session && (
          <>
            {a.orientation_missed > 0 && <div className="small">غاب {a.orientation_missed === 1 ? "مرة" : a.orientation_missed === 2 ? "مرتين" : `${a.orientation_missed} مرات`} قبل كده.</div>}
            {a.orientation_note && <div className="small">ملاحظة: {a.orientation_note}</div>}
            <div className="row">
              {remind(`عدّيت الإنترفيو، فاضل تختار ميعاد الأورينتيشن من هنا: ${link}`, "ابعتله لينك الاختيار")}
              <button className="btn" onClick={onSessions}>مواعيد الأورينتيشن</button>
            </div>
          </>
        )}
        {a.stage === "orientation" && session && <div className="small">{session.mode === "online" ? "أونلاين" : "حضور"} · {durationText(session.minutes)} · {session.place}</div>}
        {a.stage === "orientation" && <OrientationResult a={a} busy={busy} booked={!!session} run={run} onPass={passOrientation} />}

        {a.stage === "documents" && !a.nurse_id && (
          <>
            <div className="small">عدّى الأورينتيشن. الحساب بيخليه يرفع ورقه والفيش ويوافق على العقد من التطبيق.</div>
            <button className="btn btn-primary" disabled={busy} onClick={makeAccount}>اعمله حساب على التطبيق</button>
          </>
        )}
        {["documents", "accepted"].includes(a.stage) && a.nurse_id && (
          <>
            <ul className="ob-list">
              <li className={n?.docs_status === "approved" ? "ok" : ""}>الورق: {{ missing: "لسه ماتبعتش", pending: "مستني مراجعتك", approved: "اتقبل", rejected: "رجعله يعدّله" }[n?.docs_status || "missing"]}</li>
              <li className={fish ? "ok" : ""}>الفيش: {fish ? "مرفوع" : n?.criminal_waived_until ? `متأجل لحد ${n.criminal_waived_until}` : "لسه مارفعهوش"}</li>
              <li className={n?.contract_accepted_at ? "ok" : ""}>العقد: {n?.contract_accepted_at ? "وافق عليه" : "لسه ماوافقش"}</li>
            </ul>
            <div className="row">
              <button className={"btn" + (next.who === "us" && next.text.startsWith("راجع") ? " btn-primary" : "")} onClick={() => setReviewing(true)}>{n?.docs_status === "pending" || (fish && !fish.verified) ? "راجع الورق" : "افتح الورق"}</button>
              {a.stage === "documents" && ["missing", "rejected"].includes(n?.docs_status || "") && remind(`فاضل ترفع ورقك والفيش من التطبيق وتبعتهم للمراجعة: ${NURSE_URL}/nurse`, "فكّره بالورق")}
              {a.stage === "documents" && n?.docs_status === "approved" && !n.contract_accepted_at && remind(`ورقك اتقبل، فاضل توافق على عقد العمل الحر من التطبيق عشان حسابك يتفعل: ${NURSE_URL}/nurse/contract`, "فكّره بالعقد")}
              {!fish && waive}
            </div>
            {a.stage === "documents" && <div className="small muted">أول ما الورق يتقبل والعقد يتوافق عليه، الحساب بيتفعل لوحده ويوصله رسالة.</div>}
          </>
        )}
      </div>

      <div className="divider" />
      <dl className="kv">
        <dt>الموبايل</dt><dd><a className="ltr" href={`tel:${a.phone}`}>{a.phone}</a> · <a href={waLink(a.phone) || "#"} target="_blank" rel="noreferrer">واتساب</a></dd>
        {a.email && <><dt>الإيميل</dt><dd className="ltr">{a.email}</dd></>}
        <dt>الفئة</dt><dd>{CATEGORY_SHORT[a.category || ""] || "—"}{a.gender ? ` · ${a.gender === "female" ? "أنثى" : "ذكر"}` : ""}</dd>
        <dt>الخبرة</dt><dd>{a.experience_years != null ? `${a.experience_years} سنة` : "—"}</dd>
        {a.skills?.length > 0 && <><dt>المهارات</dt><dd>{a.skills.join("، ")}</dd></>}
        <dt>المناطق</dt><dd>{a.zone_ids.map((z) => zones.find((x) => x.id === z)?.name_ar).filter(Boolean).join("، ") || "—"} · ساكن {a.district || "—"}</dd>
        {a.days_note && <><dt>المواعيد</dt><dd>{a.days_note}</dd></>}
        <dt>قال إن معاه</dt><dd>{[a.has_license && "ترخيص", a.has_syndicate && "كارنيه نقابة", a.has_criminal_record && "فيش"].filter(Boolean).join("، ") || "—"}</dd>
        {a.source && <><dt>جه منين</dt><dd>{sourceText(a.source)}</dd></>}
        <dt>قدّم</dt><dd>{dateTime(a.created_at)}</dd>
        {a.score != null && <><dt>الإنترفيو</dt><dd>{a.score} من 100</dd></>}
        {a.notes && <><dt>ملاحظات</dt><dd>{a.notes}</dd></>}
        {a.activated_at && <><dt>اتفعل</dt><dd>{dateTime(a.activated_at)}</dd></>}
      </dl>
    </div>
  );
}

type Run = (fn: () => PromiseLike<{ error: unknown }>, ok: string) => Promise<boolean>;

/** The same questions for everyone, scored during the call; the total suggests, the person decides */
function InterviewSheet({ a, busy, run }: { a: Applicant; busy: boolean; run: Run }) {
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
  }, pass ? "اتقبل في الإنترفيو. وصلته رسالة يختار ميعاد الأورينتيشن ويجهّز الفيش." : "اترفض ووصلته رسالة محترمة.");

  return (
    <details open={a.stage === "interview"}>
      <summary style={{ cursor: "pointer", fontWeight: 700 }}>ورقة الإنترفيو</summary>
      {INTERVIEW_QUESTIONS.map((x) => (
        <div key={x.key} className="hr-q">
          <div className="row-between"><b>{x.q}</b><span className="small muted nowrap">{x.points} درجة</span></div>
          <div className="small muted">بندور على: {x.look}{x.must ? " (لو غلط يترفض)" : ""}</div>
          <div className="seg3">
            {([["تمام", 1], ["نص نص", 0.5], ["لأ", 0]] as const).map(([l, f]) => {
              const v = Math.floor(x.points * f);
              return <button key={l} type="button" aria-pressed={scores[x.key] === v} className={"btn btn-sm" + (scores[x.key] === v ? " btn-primary" : "")} onClick={() => setScores({ ...scores, [x.key]: v })}>{l}</button>;
            })}
          </div>
        </div>
      ))}
      <div className="stack" style={{ marginTop: 12 }}>
        {any && (
          <div className={"alert " + (!r.done ? "alert-info" : r.pass ? "alert-success" : "alert-warning")}>
            <b>{r.total} من 100.</b> {!r.done ? "كمّل باقي الأسئلة." : r.failedMust.length ? "غلط في سؤال أساسي، المقترح: يترفض." : r.pass ? "المقترح: يتقبل." : `أقل من ${PASS_SCORE}، المقترح: يترفض.`}
          </div>
        )}
        <div className="field"><label>ملاحظاتك (للإدارة بس)</label><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="أسلوبه، خبرته، الأيام اللي متاح فيها..." /></div>
        <div className="grid-2">
          <button className="btn btn-primary" disabled={busy} onClick={() => decide(true)}>اتقبل</button>
          <button className="btn btn-danger" disabled={busy} onClick={() => setRejecting((v) => !v)}>ماتقبلش</button>
        </div>
        {rejecting && (
          <div className="stack" style={{ gap: 8 }}>
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="السبب (بيوصله في الرسالة)" aria-label="سبب الرفض" />
            <button className="btn btn-danger" disabled={busy || !reason.trim()} onClick={() => decide(false)}>أكّد الرفض وابعتله</button>
          </div>
        )}
      </div>
    </details>
  );
}

function OrientationResult({ a, busy, booked, run, onPass }: { a: Applicant; busy: boolean; booked: boolean; run: Run; onPass: (note: string) => void }) {
  const supabase = supabaseBrowser();
  const [note, setNote] = useState("");
  const [ask, setAsk] = useState<"repeat" | "reject" | null>(null);
  const decide = (result: string, ok: string) => run(() => supabase.rpc("decide_orientation", { p_applicant: a.id, p_result: result, p_note: note || null }), ok);
  return (
    <details open={booked}>
      <summary style={{ cursor: "pointer", fontWeight: 700 }}>نتيجة الأورينتيشن</summary>
      <div className="stack" style={{ marginTop: 10 }}>
        <button className="btn btn-primary" disabled={busy} onClick={() => onPass("")}>اتقبل، واعمله حساب</button>
        <div className="grid-3">
          <button className="btn" disabled={busy || !booked} onClick={() => decide("absent", "اتسجل إنه ماحضرش، ووصله لينك يختار ميعاد تاني.")}>ماحضرش</button>
          <button className="btn" disabled={busy} aria-pressed={ask === "repeat"} onClick={() => setAsk(ask === "repeat" ? null : "repeat")}>يعيده</button>
          <button className="btn btn-danger" disabled={busy} aria-pressed={ask === "reject"} onClick={() => setAsk(ask === "reject" ? null : "reject")}>ماتقبلش</button>
        </div>
        {ask && (
          <div className="stack" style={{ gap: 8 }}>
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={ask === "repeat" ? "يراجع إيه؟ (بيوصله في الرسالة)" : "السبب (بيوصله في الرسالة)"} aria-label="ملاحظة" />
            <button className={"btn" + (ask === "reject" ? " btn-danger" : " btn-primary")} disabled={busy || !note.trim()}
              onClick={() => decide(ask, ask === "repeat" ? "وصلته رسالة يختار ميعاد تاني." : "اترفض ووصلته رسالة محترمة.")}>{ask === "repeat" ? "أكّد وابعتله" : "أكّد الرفض وابعتله"}</button>
          </div>
        )}
      </div>
    </details>
  );
}

/** Sessions the applicants choose from, with who is coming */
function OrientationSessions({ sessions, people, onChanged, onOpen }: { sessions: Session[]; people: Applicant[]; onChanged: () => void; onOpen: (id: string) => void }) {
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
    if (new Date(starts_at).getTime() < Date.now() + 2 * 3600000) { setMsg({ kind: "danger", text: "اختار ميعاد بعد ساعتين من دلوقتي على الأقل" }); return; }
    if (f.mode === "online" && !/^https?:\/\/\S+$/i.test(f.place.trim())) { setMsg({ kind: "danger", text: "حط لينك الاجتماع كامل، ويبدأ بـ https" }); return; }
    setBusy(true);
    const { error } = await supabase.from("orientation_sessions").insert({ starts_at, mode: f.mode, place: f.place.trim(), minutes: Number(f.minutes), capacity: Number(f.capacity) });
    setBusy(false);
    if (error) { setMsg({ kind: "danger", text: errorText(error) }); return; }
    setMsg({ kind: "success", text: "الميعاد اتفتح، وبيظهر للي عدّوا الإنترفيو على طول." }); setF({ ...f, day: "" }); onChanged();
  }
  async function cancel(s: Session) {
    setBusy(true);
    const { data, error } = await supabase.rpc("cancel_orientation", { p_session: s.id });
    setBusy(false); setCancelling(null);
    setMsg(error ? { kind: "danger", text: errorText(error) } : { kind: "success", text: Number(data) > 0 ? "الميعاد اتلغى، واللي حاجزين وصلتهم رسالة يختاروا غيره." : "الميعاد اتلغى." });
    onChanged();
  }
  const card = (s: Session) => (
    <div key={s.id} className="card card-pad stack" style={{ gap: 8 }}>
      <div className="row-between"><b>{dateTime(s.starts_at)}</b><span className="chip">{booked(s).length} من {s.capacity}</span></div>
      <div className="small muted" style={{ overflowWrap: "anywhere" }}>{s.mode === "online" ? "أونلاين" : "حضور"} · {durationText(s.minutes)} · {s.place}</div>
      <div className="row">{booked(s).map((p) => <button key={p.id} className="btn btn-sm" onClick={() => onOpen(p.id)}>{p.full_name}</button>)}{booked(s).length === 0 && <span className="small muted">لسه محدش حجز</span>}</div>
      {!past(s.starts_at) && (cancelling === s.id
        ? <div className="row"><span className="small">{booked(s).length ? "اللي حاجزين هتوصلهم رسالة إلغاء." : "الميعاد هيختفي."}</span><button className="btn btn-sm btn-danger" disabled={busy} onClick={() => cancel(s)}>أكّد الإلغاء</button><button className="btn btn-sm" onClick={() => setCancelling(null)}>رجوع</button></div>
        : <button className="btn btn-ghost btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => setCancelling(s.id)}>الغي الميعاد</button>)}
    </div>
  );
  return (
    <div className="board">
      <div className="stack">
        {msg && <div className={"alert alert-" + msg.kind}>{msg.text}</div>}
        {waitingResult.length > 0 && <><h2>مستنية تسجّل النتيجة</h2>{waitingResult.map(card)}</>}
        <h2>المواعيد الجاية</h2>
        {choosing > 0 && <div className="alert alert-info small">{choosing === 1 ? "فيه واحد عدّى" : `فيه ${choosing} عدّوا`} الإنترفيو ولسه بيختار ميعاد.</div>}
        {coming.length === 0 && <div className="card empty">مفيش مواعيد مفتوحة. افتح ميعاد عشان اللي عدّوا الإنترفيو يحجزوا.</div>}
        {coming.map(card)}
      </div>
      <div className="stack">
        <form className="card card-pad stack" onSubmit={add}>
          <h2>افتح ميعاد جديد</h2>
          <div className="grid-2">
            <div className="field"><label htmlFor="o-day">اليوم</label><input id="o-day" className="input" type="date" required value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} /></div>
            <div className="field"><label htmlFor="o-time">الساعة</label><input id="o-time" className="input" type="time" required value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></div>
          </div>
          <div className="grid-2">
            {([["online", "أونلاين"], ["in_person", "حضور"]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={f.mode === k} className={"btn" + (f.mode === k ? " btn-primary" : "")} onClick={() => setF({ ...f, mode: k, place: "" })}>{l}</button>)}
          </div>
          <div className="field"><label htmlFor="o-place">{f.mode === "online" ? "لينك الاجتماع" : "العنوان، أو لينك المكان على الخريطة"}</label>
            <input id="o-place" className={"input" + (f.mode === "online" ? " ltr" : "")} style={{ display: "block" }} required value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} placeholder={f.mode === "online" ? "https://meet.google.com/..." : ""} /></div>
          <div className="grid-2">
            <div className="field"><label htmlFor="o-min">المدة (دقيقة)</label><input id="o-min" className="input" type="number" min={15} max={600} step={15} required value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} /></div>
            <div className="field"><label htmlFor="o-cap">عدد الأماكن</label><input id="o-cap" className="input" type="number" min={1} max={200} required value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value })} /></div>
          </div>
          <button className="btn btn-primary" disabled={busy}>افتح الميعاد</button>
        </form>
        <div className="card card-pad">
          <b>بنشرح إيه في الأورينتيشن</b>
          <ul className="ob-list small" style={{ marginTop: 8 }}>{ORIENTATION_TOPICS.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
      </div>
    </div>
  );
}

function InterviewSettings() {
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
    if (email && !/^\S+@\S+\.\S+$/.test(email)) { setMsg({ kind: "danger", text: "الإيميل مش صحيح" }); return; }
    const { error } = await supabase.from("settings").upsert(KEYS.map((k) => ({ key: k, value: k === "interview_minutes" ? Number(c[k] || 20) : k === "interviewer_whatsapp" ? String(c[k] || "").replace(/[^0-9]/g, "") : c[k] ?? "" })));
    setMsg(error ? { kind: "danger", text: errorText(error) } : { kind: "success", text: "اتحفظ. المواعيد الجديدة بتظهر للمتقدمين على طول." });
  }
  return (
    <div className="card card-pad stack">
      <b>مواعيد الإنترفيو</b>
      <div className="small muted">المتقدم بيختار من المواعيد دي بس، والإنترفيو بيتحط على الكاليندر بلينك Meet ومحمد مدعو عليه.</div>
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        {DAYS.map((d, i) => (
          <button key={d} type="button" className={"btn btn-sm" + (days.includes(i) ? " btn-primary" : "")} onClick={() => set("interview_days", days.includes(i) ? days.filter((x) => x !== i) : [...days, i].sort())}>{d}</button>
        ))}
      </div>
      <div className="grid-3">
        <div className="field"><label>من الساعة</label><input className="input" type="time" value={String(c.interview_from || "19:00")} onChange={(e) => set("interview_from", e.target.value)} /></div>
        <div className="field"><label>لحد الساعة</label><input className="input" type="time" value={String(c.interview_to || "22:00")} onChange={(e) => set("interview_to", e.target.value)} /></div>
        <div className="field"><label>مدة الإنترفيو (دقيقة)</label><input className="input" type="number" min={10} max={60} step={5} value={String(c.interview_minutes ?? 20)} onChange={(e) => set("interview_minutes", e.target.value)} /></div>
      </div>
      <div className="grid-3">
        <div className="field"><label>اللي بيعمل الإنترفيو</label><input className="input" value={String(c.interviewer_name || "")} onChange={(e) => set("interviewer_name", e.target.value)} /></div>
        <div className="field"><label>إيميله (جوجل كاليندر)</label><input className="input ltr" style={{ display: "block" }} value={String(c.interviewer_email || "")} onChange={(e) => set("interviewer_email", e.target.value)} placeholder="name@gmail.com" /></div>
        <div className="field"><label>واتسابه (للتذكير)</label><input className="input ltr" style={{ display: "block" }} value={String(c.interviewer_whatsapp || "")} onChange={(e) => set("interviewer_whatsapp", e.target.value)} placeholder="01xxxxxxxxx" /></div>
      </div>
      {!c.interviewer_email && <div className="alert alert-warning small">حط إيميل محمد عشان الإنترفيوهات توصل على الكاليندر بتاعه.</div>}
      <button className="btn btn-primary" style={{ alignSelf: "flex-start" }} onClick={save}>حفظ</button>
      {msg && <div className={"alert alert-" + msg.kind}>{msg.text}</div>}
    </div>
  );
}
