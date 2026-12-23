"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { dateTime, errorText, waLink } from "@/lib/format";
import { CATEGORY_SHORT, STAGES } from "@/lib/hiring";
import { SITE_URL } from "@/lib/site";

type Applicant = {
  id: string; full_name: string; phone: string; email: string | null; gender: string | null; category: string | null;
  zone_ids: number[]; has_license: boolean | null; has_syndicate: boolean | null; has_criminal_record: boolean | null;
  experience_years: number | null; skills: string[]; district: string | null; days_note: string | null; source: string | null;
  stage: string; interview_at: string | null; meet_link: string | null; score: number | null; notes: string | null;
  screen_note: string | null; reject_reason: string | null; token: string; nurse_id: string | null; created_at: string;
  nurses: { docs_status: string; contract_accepted_at: string | null; criminal_waived_until: string | null } | null;
};
type Zone = { id: number; name_ar: string };
const DAYS = ["الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"];

/** Hiring: applicants by stage, interview results, creating the nurse account, interview hours */
export default function HiringBoard() {
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Applicant[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [tab, setTab] = useState("screening");
  const [sel, setSel] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("applicants")
      .select("*, nurses(docs_status, contract_accepted_at, criminal_waived_until)").order("created_at", { ascending: false }).limit(500);
    if (error) setMsg({ kind: "danger", text: errorText(error) }); else setRows((data as unknown as Applicant[]) || []);
  }, [supabase]);
  useEffect(() => {
    load();
    supabase.from("zones").select("id, name_ar").eq("active", true).order("id").then(({ data }: { data: Zone[] | null }) => setZones(data || []));
    const ch = supabase.channel("hiring").on("postgres_changes", { event: "*", schema: "public", table: "applicants" }, () => load()).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [supabase, load]);

  const counts = useMemo(() => Object.fromEntries(STAGES.map((s) => [s.key, rows.filter((r) => r.stage === s.key).length])), [rows]);
  const list = rows.filter((r) => r.stage === tab).sort((a, b) => tab === "interview" ? String(a.interview_at).localeCompare(String(b.interview_at)) : 0);
  const selected = rows.find((r) => r.id === sel) || null;
  const todayInterviews = rows.filter((r) => r.stage === "interview" && r.interview_at && new Date(r.interview_at).toDateString() === new Date().toDateString()).length;
  const joinUrl = `${SITE_URL}/join`;

  return (
    <>
      <div className="page-head">
        <div><h1>التوظيف</h1><div className="muted small">المتقدمين من لينك التقديم، والإنترفيوهات بتتحجز لوحدها على كاليندر محمد</div></div>
        <button className="btn btn-sm" onClick={() => { navigator.clipboard.writeText(joinUrl); setMsg({ kind: "success", text: "لينك التقديم اتنسخ: " + joinUrl }); }}>📋 انسخ لينك التقديم</button>
      </div>
      {msg && <div className={"alert alert-" + msg.kind} style={{ marginBottom: 10 }}>{msg.text}</div>}
      {todayInterviews > 0 && <div className="alert alert-info" style={{ marginBottom: 10 }}>📅 عندكم {todayInterviews} إنترفيو النهارده.</div>}
      <div className="tabs" role="tablist">
        {STAGES.map((s) => (
          <button key={s.key} role="tab" aria-selected={tab === s.key} className={"tab" + (tab === s.key ? " active" : "")} onClick={() => { setTab(s.key); setSel(null); }}>
            {s.label} <span className="count">{counts[s.key] || 0}</span>
          </button>
        ))}
      </div>
      <div className="small muted" style={{ margin: "6px 0 10px" }}>{STAGES.find((s) => s.key === tab)?.hint}</div>
      <div className="board">
        <div className="req-list">
          {list.length === 0 && <div className="card empty">مفيش حد هنا</div>}
          {list.map((a) => (
            <div key={a.id} className={"card req-item" + (sel === a.id ? " selected" : "")} role="button" tabIndex={0} onClick={() => setSel(a.id)} onKeyDown={(e) => { if (e.key === "Enter") setSel(a.id); }}>
              <div>
                <div className="row"><span className="title">{a.full_name}</span><span className="chip">{CATEGORY_SHORT[a.category || ""] || "—"}</span>
                  {a.experience_years != null && <span className="small muted">{a.experience_years} سنة خبرة</span>}</div>
                <div className="muted small"><span className="ltr">{a.phone}</span> · {a.district || "—"} · قدّم {dateTime(a.created_at)}</div>
                {a.stage === "interview" && a.interview_at && <div className="small"><b>📅 {dateTime(a.interview_at)}</b>{a.meet_link ? " · لينك Meet جاهز" : " · اللينك بيتجهز"}</div>}
                {a.stage === "applied" && a.screen_note && <div className="small" style={{ color: "var(--danger)" }}>{a.screen_note}</div>}
              </div>
            </div>
          ))}
        </div>
        <div>
          {selected ? <ApplicantDetail key={selected.id} a={selected} zones={zones} onChanged={load} /> : <InterviewSettings />}
        </div>
      </div>
    </>
  );
}

function ApplicantDetail({ a, zones, onChanged }: { a: Applicant; zones: Zone[]; onChanged: () => void }) {
  const supabase = supabaseBrowser();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);
  const [notes, setNotes] = useState(a.notes || "");
  const [score, setScore] = useState(a.score ? String(a.score) : "");
  const [reason, setReason] = useState("");
  const [account, setAccount] = useState<{ phone: string; password: string } | null>(null);
  const link = `${SITE_URL}/join/${a.token}`;
  const first = a.full_name.split(" ")[0];

  async function run(fn: () => PromiseLike<{ error: unknown }>, ok: string) {
    setBusy(true); setMsg(null);
    const { error } = await fn();
    setBusy(false);
    if (error) setMsg({ kind: "danger", text: errorText(error) }); else { setMsg({ kind: "success", text: ok }); onChanged(); }
  }
  async function makeAccount() {
    setBusy(true); setMsg(null);
    const res = await fetch("/api/admin/nurses", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ full_name: a.full_name, phone: a.phone, gender: a.gender, category: a.category || "aide", zone_ids: a.zone_ids, applicant_id: a.id }) });
    const j = await res.json();
    setBusy(false);
    if (!res.ok) { setMsg({ kind: "danger", text: j.error || "حصلت مشكلة" }); return; }
    setAccount({ phone: j.phone, password: j.password }); onChanged();
  }
  const accountText = account ? `أهلاً ${first} 👋 أهلاً بيك في فريق قريب 💚\nادخل على التطبيق: ${SITE_URL}/login\nرقمك: ${account.phone}\nالباسورد: ${account.password}\n\nأول ما تدخل: ارفع ورقك من "حسابي"، ووافق على عقد العمل الحر، وحط صورتك. وبعد المراجعة هتبدأ تستقبل طلبات.` : "";

  return (
    <div className="card card-pad detail">
      <div className="row-between"><h2>{a.full_name}</h2><span className="chip">{STAGES.find((s) => s.key === a.stage)?.label}</span></div>
      {msg && <div className={"alert alert-" + msg.kind} style={{ marginTop: 8 }}>{msg.text}</div>}
      <dl className="kv" style={{ marginTop: 10 }}>
        <dt>الموبايل</dt><dd><a className="ltr" href={`tel:${a.phone}`}>{a.phone}</a> · <a href={waLink(a.phone) || "#"} target="_blank" rel="noreferrer">واتساب</a></dd>
        {a.email && <><dt>الإيميل</dt><dd className="ltr">{a.email}</dd></>}
        <dt>الفئة</dt><dd>{CATEGORY_SHORT[a.category || ""] || "—"}{a.gender ? ` · ${a.gender === "female" ? "أنثى" : "ذكر"}` : ""}</dd>
        <dt>الخبرة</dt><dd>{a.experience_years ?? "—"} سنة</dd>
        {a.skills?.length > 0 && <><dt>المهارات</dt><dd>{a.skills.join("، ")}</dd></>}
        <dt>المناطق</dt><dd>{a.zone_ids.map((z) => zones.find((x) => x.id === z)?.name_ar).filter(Boolean).join("، ") || "—"} · ساكن {a.district || "—"}</dd>
        {a.days_note && <><dt>المواعيد</dt><dd>{a.days_note}</dd></>}
        <dt>الورق</dt><dd>{a.category !== "aide" && <>ترخيص {a.has_license ? "✓" : "✗"} · نقابة {a.has_syndicate ? "✓" : "✗"} · </>}فيش {a.has_criminal_record ? "✓" : "✗"}</dd>
        {a.source && <><dt>جه منين</dt><dd>{a.source}</dd></>}
      </dl>

      {a.stage === "applied" && (
        <div className="stack" style={{ marginTop: 10 }}>
          <div className="small">الفرز التلقائي وقفه: <b>{a.screen_note}</b>. لو شايفه مناسب عدّيه، وهيوصله لينك يختار ميعاد.</div>
          <button className="btn btn-primary" disabled={busy} onClick={() => run(() => supabase.rpc("move_applicant", { p_applicant: a.id, p_stage: "screening" }), "اتعدّى ووصله لينك اختيار الميعاد.")}>عدّيه للإنترفيو</button>
        </div>
      )}
      {a.stage === "screening" && (
        <div className="stack" style={{ marginTop: 10 }}>
          <div className="small">اتبعتله لينك يختار منه ميعاد. لو ماحجزش، فكّره:</div>
          <a className="btn" target="_blank" rel="noreferrer" href={waLink(a.phone, `أهلاً ${first} 👋 معاك قريب. تقديمك اتقبل مبدئياً، فاضل تختار ميعاد الإنترفيو من هنا: ${link}`) || "#"}>ابعتله اللينك تاني على واتساب</a>
        </div>
      )}
      {a.stage === "interview" && (
        <div className="stack" style={{ marginTop: 10 }}>
          <div><b>📅 {a.interview_at ? dateTime(a.interview_at) : "—"}</b></div>
          {a.meet_link ? <a className="btn btn-primary" href={a.meet_link} target="_blank" rel="noreferrer">ادخل الإنترفيو (Meet)</a> : <div className="small muted">لينك Meet بيتجهز على الكاليندر.</div>}
        </div>
      )}
      {["interview", "screening", "applied"].includes(a.stage) && (
        <>
          <div className="divider" />
          <h3 className="section-title">نتيجة الإنترفيو</h3>
          <div className="field"><label>ملاحظاتك</label><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="أسلوبه، خبرته، الأيام اللي متاح فيها..." /></div>
          <div className="field" style={{ maxWidth: 160 }}><label>تقييمك من 10</label><input className="input" type="number" min={1} max={10} value={score} onChange={(e) => setScore(e.target.value)} /></div>
          <div className="grid-2">
            <button className="btn btn-primary" disabled={busy} onClick={() => run(() => supabase.rpc("decide_applicant", { p_applicant: a.id, p_pass: true, p_note: notes || null, p_score: score ? Number(score) : null }), "عدّى ✓ اعمله حساب على التطبيق من تحت.")}>✓ عدّى</button>
            <div className="stack" style={{ gap: 6 }}>
              <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="سبب الرفض (بيوصله بلطف)" />
              <button className="btn btn-danger" disabled={busy || !reason.trim()} onClick={() => run(() => supabase.rpc("decide_applicant", { p_applicant: a.id, p_pass: false, p_note: reason, p_score: score ? Number(score) : null }), "اترفض ووصله رسالة محترمة.")}>✗ ماعدّاش</button>
            </div>
          </div>
        </>
      )}
      {a.stage === "documents" && (
        <>
          <div className="divider" />
          {!a.nurse_id ? (
            <div className="stack">
              <div className="small">عدّى الإنترفيو{a.score ? ` (${a.score}/10)` : ""}. اعمله حساب على التطبيق، وهيرفع ورقه ويوافق على العقد من هناك.</div>
              <button className="btn btn-primary" disabled={busy} onClick={makeAccount}>اعمله حساب على التطبيق</button>
            </div>
          ) : (
            <div className="stack">
              <div className="small">حسابه اتعمل. الورق: <b>{a.nurses?.docs_status === "pending" ? "مستني مراجعتك (صفحة الممرضين)" : a.nurses?.docs_status === "approved" ? "اتراجع ✓" : "لسه مارفعش"}</b> · العقد: <b>{a.nurses?.contract_accepted_at ? "وافق ✓" : "لسه"}</b></div>
              {a.nurses?.criminal_waived_until
                ? <div className="small muted">مسموح يشتغل من غير فيش لحد {a.nurses.criminal_waived_until}</div>
                : <button className="btn btn-sm" disabled={busy} onClick={() => run(() => supabase.rpc("waive_criminal_record", { p_nurse: a.nurse_id, p_days: 30 }), "يقدر يكمّل ورقه ويشتغل من غير الفيش لمدة 30 يوم، وبعدها لازم يرفعه.")}>يشتغل مؤقتاً من غير فيش (30 يوم)</button>}
            </div>
          )}
          {account && (
            <div className="alert alert-success stack" style={{ marginTop: 10 }}>
              <div>الباسورد: <b className="ltr">{account.password}</b> (بيظهر مرة واحدة)</div>
              <a className="btn btn-sm" target="_blank" rel="noreferrer" href={waLink(a.phone, accountText) || "#"}>ابعتله بيانات الدخول على واتساب</a>
            </div>
          )}
        </>
      )}
      {a.stage === "rejected" && a.reject_reason && <div className="small muted" style={{ marginTop: 10 }}>سبب الرفض: {a.reject_reason}</div>}
      {a.notes && a.stage !== "interview" && <div className="small" style={{ marginTop: 10 }}>ملاحظات الإنترفيو: {a.notes}</div>}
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
