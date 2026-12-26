"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { END_REASON, cairoInput, fromCairoInput, workedText } from "@/lib/journey";
import { dateTime, errorText, money } from "@/lib/format";

export type Session = {
  id: string; status: string; starts_at: string; ends_at: string; session_no: number | null; nurse_id: string | null; open_since: string | null;
  urgent_at?: string | null; urgent_closed_at?: string | null;
  reading_alert?: string | null; reading_alert_at?: string | null; reading_closed_at?: string | null; nurse_out_at?: string | null; confirm_asked_at?: string | null; nurse_confirmed_at?: string | null;
  started_at?: string | null; ended_at?: string | null; due_at?: string | null; end_reason?: string | null; end_note?: string | null; early_seen_at?: string | null;
  nurse_amount: number | null; nurses: { full_name: string; phone: string } | null;
  shift_claims?: { id: string; status: string; created_at: string; nurses: { full_name: string; phone: string } | null }[];
};
type NurseOpt = { id: string; full_name: string; category: string; docs_status: string; status: string };

const STATUS: Record<string, string> = { scheduled: "مستنية", confirmed: "مستنية", on_the_way: "في الطريق", arrived: "وصل", started: "شغال", handed_over: "اتسلّمت", completed: "خلصت", cancelled: "اتلغت", no_show: "ماحضرش" };

/** One session of a request: change its nurse, or open it to the nurses and approve who claims it */
export default function SessionPanel({ s, title, sessions, onClose, onDone }: {
  s: Session; title: string; sessions: number; onClose: () => void; onDone: () => void;
}) {
  const supabase = supabaseBrowser();
  const [nurses, setNurses] = useState<NurseOpt[]>([]);
  const [pick, setPick] = useState("");
  const [scope, setScope] = useState<"one" | "rest">("one");
  const [note, setNote] = useState("");
  const [edit, setEdit] = useState<{ start: string; end: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);
  const waiting = ["scheduled", "confirmed"].includes(s.status);
  const editable = waiting || ["on_the_way", "arrived"].includes(s.status);   // broke down on the way, or cannot go in
  const past = !["completed", "cancelled", "no_show"].includes(s.status) && new Date(s.starts_at).getTime() < Date.now();
  const running = ["started", "handed_over"].includes(s.status) && new Date(s.due_at || s.ends_at).getTime() > Date.now();
  const timed = ["started", "handed_over", "completed"].includes(s.status);
  const claims = (s.shift_claims || []).filter((c) => c.status === "pending");

  useEffect(() => {
    supabase.from("nurses").select("id, full_name, category, docs_status, status").eq("status", "approved").order("full_name")
      .then(({ data }: { data: NurseOpt[] | null }) => setNurses(data || []));
  }, [supabase]);

  async function run(fn: () => PromiseLike<{ data?: unknown; error: unknown }>, ok: (d: unknown) => string) {
    setBusy(true); setMsg(null);
    const { data, error } = await fn();
    setBusy(false);
    if (error) setMsg({ kind: "danger", text: errorText(error) });
    else { setMsg({ kind: "success", text: ok(data) }); onDone(); }
  }

  return (
    <div className="backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal card card-pad stack" style={{ width: "min(520px, 100%)" }} onClick={(e) => e.stopPropagation()}>
        <div className="row-between">
          <h2 style={{ margin: 0 }}>{title}</h2>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="قفل">✕</button>
        </div>
        <div className="small muted">
          {sessions > 1 && s.session_no ? `جلسة ${s.session_no} من ${sessions} · ` : ""}{dateTime(s.starts_at)}
          {s.nurse_amount ? ` · للممرض ${money(s.nurse_amount)}` : ""}
        </div>
        <div className="row-between">
          <span>{s.nurses ? <><b>{s.nurses.full_name}</b> · <a className="ltr" href={`tel:${s.nurses.phone}`}>{s.nurses.phone}</a></> : s.open_since ? <b style={{ color: "var(--warning)" }}>معروضة على الممرضين</b> : <b style={{ color: "var(--danger)" }}>مفيش ممرض</b>}</span>
          <span className="chip">{STATUS[s.status] || s.status}</span>
        </div>
        {msg && <div className={"alert alert-" + msg.kind}>{msg.text}</div>}

        {waiting && s.nurse_id && !s.nurse_out_at && new Date(s.starts_at).getTime() > Date.now() && (s.nurse_confirmed_at
          ? <div className="small" style={{ color: "var(--success)" }}>✓ أكد إنه جاي ({dateTime(s.nurse_confirmed_at)})</div>
          : <div className="row-between"><span className="small">{s.confirm_asked_at ? "اتسأل ولسه ماأكدش إنه جاي" : "بيتسأل قبلها بيوم الساعة 12 الضهر"}</span>
              <button className="btn btn-sm" disabled={busy} onClick={() => run(() => supabase.rpc("confirm_shift", { p_visit: s.id }), () => "اتسجل إنه أكد بالتليفون.")}>أكد بالتليفون</button></div>)}
        {timed && (
          <div className="stack" style={{ gap: 6 }}>
            <div className="row-between">
              <span><b>الوقت الفعلي:</b> {workedText(s.started_at, s.ended_at) || "البداية مش متسجلة"}</span>
              {!edit && <button className="btn btn-sm" onClick={() => setEdit({ start: cairoInput(s.started_at || s.starts_at), end: cairoInput(s.ended_at || s.due_at || s.ends_at) })}>عدّل الوقت</button>}
            </div>
            {s.end_reason && <div className="alert alert-warning row-between"><span>خلص قبل وقته: {s.end_reason === "replaced" ? "ممرض تاني استلم" : s.end_reason === "nurse" ? "ظرف عند الممرض" : END_REASON[s.end_reason]}{s.end_note ? `، ${s.end_note}` : ""}</span>
              {!s.early_seen_at && <button className="btn btn-sm" disabled={busy} onClick={() => run(() => supabase.rpc("close_shift_early", { p_visit: s.id }), () => "اتسجل إنك راجعتها، واتشالت من القايمة.")}>اتابعت</button>}</div>}
            {edit && <>
              <div className="grid-2">
                <div className="field"><label htmlFor="t-start">بدأ</label><input id="t-start" className="input" type="datetime-local" value={edit.start} onChange={(e) => setEdit({ ...edit, start: e.target.value })} /></div>
                {s.status === "completed" && <div className="field"><label htmlFor="t-end">خلص</label><input id="t-end" className="input" type="datetime-local" value={edit.end} onChange={(e) => setEdit({ ...edit, end: e.target.value })} /></div>}
              </div>
              <div className="row">
                <button className="btn btn-sm btn-primary" disabled={busy || !edit.start || (s.status === "completed" && !edit.end)} onClick={() => run(
                  () => supabase.rpc("set_visit_times", { p_visit: s.id, p_start: fromCairoInput(edit.start), p_end: s.status === "completed" ? fromCairoInput(edit.end) : null }),
                  () => { setEdit(null); return "الوقت اتعدّل. القديم محفوظ في السجل."; })}>احفظ الوقت</button>
                <button className="btn btn-sm btn-ghost" onClick={() => setEdit(null)}>رجوع</button>
              </div>
            </>}
          </div>
        )}
        {claims.length > 0 && (
          <div className="stack" style={{ gap: 6 }}>
            <b className="small">عايزين ياخدوها ({claims.length})</b>
            {claims.map((c) => (
              <div key={c.id} className="row-between" style={{ padding: "6px 0", borderBottom: "1px solid var(--border)" }}>
                <span>{c.nurses?.full_name} · <span className="small muted">{dateTime(c.created_at)}</span></span>
                <div className="row" style={{ flexWrap: "nowrap" }}>
                  <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => run(() => supabase.rpc("decide_claim", { p_claim: c.id, p_ok: true }), () => `اتسجلت لـ ${c.nurses?.full_name} ووصلها تفاصيل الحالة.`)}>✓ وافق</button>
                  <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => run(() => supabase.rpc("decide_claim", { p_claim: c.id, p_ok: false }), () => "اترفض.")}>✗</button>
                </div>
              </div>
            ))}
          </div>
        )}

        {past && (
          <div className={"alert stack " + (running ? "alert-info" : "alert-warning")} style={{ gap: 6 }}>
            <b>{running ? "الزيارة شغالة وفي وقتها. اقفلها من هنا بس لو الممرض مش قادر يقفلها." : "الميعاد عدّى والزيارة لسه مفتوحة. كلّم الممرض واسأله حصل إيه."}</b>
            <div className="row">
              <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => confirm("متأكد إن الزيارة اتعملت؟ هتتحسب للممرض ولو آخر زيارة الفاتورة هتطلع.") &&
                run(() => supabase.rpc("complete_visit", { p_visit: s.id }), () => "الزيارة اتقفلت واتحسبت للممرض.")}>اتعملت، اقفلها</button>
              {sessions > 1 && ["scheduled", "confirmed", "on_the_way"].includes(s.status) && (
                <button className="btn btn-sm" disabled={busy} onClick={() => confirm("الجلسة دي ماحصلتش؟ مش هتتحسب للممرض. فلوس العميل مش بتتعدل لوحدها، فاتفق معاه على تعويض أو استرداد.") &&
                  run(() => supabase.rpc("mark_visit_missed", { p_visit: s.id }), () => "اتسجل إن الجلسة ماحصلتش.")}>ماحصلتش</button>
              )}
              {waiting && s.nurse_id && !s.nurse_out_at && (
                <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => confirm("الممرض ماراحش خالص؟ الأسرة هيوصلها اعتذار وإننا بندور على بديل، وتقدر تلغي من غير رسوم.") &&
                  run(() => supabase.rpc("record_no_show", { p_visit: s.id }), () => "اتسجل عليه. حط ممرض بديل دلوقتي، وقرر العذر من متابعة الفريق.")}>الممرض ماراحش</button>
              )}
            </div>
            {sessions <= 1 && <div className="small">لو ماحصلتش، الغي الطلب نفسه عشان فلوس العميل تتحسب صح.</div>}
          </div>
        )}

        {editable ? (
          <>
            {sessions > 1 && (
              <div className="seg" role="radiogroup" aria-label="يطبق على">
                <button type="button" className={scope === "one" ? "on" : ""} onClick={() => setScope("one")}>الجلسة دي بس</button>
                <button type="button" className={scope === "rest" ? "on" : ""} onClick={() => setScope("rest")}>دي وكل اللي بعدها</button>
              </div>
            )}
            {!waiting && <div className="alert alert-info">الممرض {STATUS[s.status]}. لو عطل ومش هيكمل، حط بديل من هنا.</div>}
            <div className="field"><label>حط ممرض</label>
              <div className="row" style={{ flexWrap: "nowrap", gap: 6 }}>
                <select className="select" value={pick} onChange={(e) => setPick(e.target.value)}>
                  <option value="">اختار</option>
                  {nurses.filter((n) => n.id !== s.nurse_id).map((n) => <option key={n.id} value={n.id}>{n.full_name}{n.docs_status !== "approved" ? " (ورقه مش متراجع)" : ""}</option>)}
                </select>
                <button className="btn btn-primary" disabled={busy || !pick} onClick={() => run(
                  () => supabase.rpc("reassign_sessions", { p_visit: s.id, p_nurse: pick, p_scope: scope }),
                  (d) => `اتسجل على ${d} جلسة. الممرض وصله تفاصيل الحالة، واللي قبله اتبلغ، والعميل عرف مين جاي.`)}>حطه</button>
              </div></div>
            <div className="divider" />
            <div className="field"><label>أو اعرضها على الممرضين يسجلوا عليها</label>
              <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة تظهر لهم (اختياري): مثلاً محتاجين ممرضة ست" />
              <button className="btn" style={{ marginTop: 6 }} disabled={busy} onClick={() => run(
                () => supabase.rpc("open_sessions", { p_visit: s.id, p_scope: scope, p_note: note || null }),
                (d) => `اتعرضت على ${d} ممرض مناسب في المنطقة. أول ما حد يسجل هيوصلك، وانت توافق.`)}>📣 اعرضها</button>
              <div className="small muted">الممرضين بيشوفوا المنطقة والميعاد والمبلغ بس، والعنوان بيوصل للي توافق عليه.</div>
            </div>
          </>
        ) : (
          <div className="small muted">الجلسة دي {STATUS[s.status] || s.status}، مش ممكن تتغير.</div>
        )}
      </div>
    </div>
  );
}
