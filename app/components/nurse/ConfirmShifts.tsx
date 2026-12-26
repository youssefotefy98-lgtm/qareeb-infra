"use client";

import "@/app/journey.css";
import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { clock, dayText } from "@/lib/journey";
import ShiftRules, { OutCost, lastCallText, usePolicy } from "@/components/nurse/ShiftRules";

type Ask = { visit_id: string; request_code: number; service: string; starts_at: string; district: string | null; zone: string | null;
  session_no: number | null; sessions: number; confirmed_at: string | null };
const REASONS = [
  { k: "sick", label: "تعب أو مرض" }, { k: "family", label: "ظرف عائلي" }, { k: "transport", label: "مشكلة في المواصلات" },
  { k: "busy", label: "ارتباط تاني" }, { k: "other", label: "سبب تاني" },
];

/** "Are you coming tomorrow?" One card per visit until it is answered. Saying no asks why, and says what it costs before it is sent. */
export default function ConfirmShifts({ female, onChanged }: { female: boolean; onChanged?: () => void }) {
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Ask[]>([]);
  const rules = usePolicy();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);
  const [out, setOut] = useState<Ask | null>(null);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const g = (f: string, m: string) => (female ? f : m);

  const load = useCallback(async () => {
    const { data } = await supabase.rpc("my_confirmations");
    setRows((data as Ask[]) || []);
  }, [supabase]);
  useEffect(() => {
    load();
    const ch = supabase.channel("confirm-shifts").on("postgres_changes", { event: "*", schema: "public", table: "visits" }, () => load()).subscribe();
    const poll = setInterval(load, 60000);
    window.addEventListener("focus", load);
    return () => { supabase.removeChannel(ch); clearInterval(poll); window.removeEventListener("focus", load); };
  }, [supabase, load]);

  async function yes(a: Ask) {
    setBusy(true); setMsg(null);
    const { error } = await supabase.rpc("confirm_shift", { p_visit: a.visit_id });
    setBusy(false);
    setMsg(error ? { kind: "danger", text: errorText(error) } : { kind: "success", text: `تمام، اتسجل إنك ${g("جاية", "جاي")} ${dayText(a.starts_at)} الساعة ${clock(a.starts_at)}. هنفكرك قبلها بساعتين.` });
    if (!error) load();
  }
  async function no() {
    if (!out) return;
    setBusy(true); setMsg(null);
    const { error } = await supabase.rpc("back_out", { p_visit: out.visit_id, p_reason: reason, p_note: note || null });
    setBusy(false);
    setMsg(error ? { kind: "danger", text: errorText(error) } : { kind: "success", text: "اتسجل اعتذارك، والإدارة بتدور على بديل. لو عندك إثبات للعذر ابعته للإدارة." });
    if (!error) { setOut(null); load(); onChanged?.(); }
  }

  const asks = rows.filter((r) => !r.confirmed_at);
  if (!asks.length && !msg && !out) return null;
  return (
    <>
      {msg && !out && <div className={"alert alert-" + msg.kind} role="status">{msg.text}</div>}
      {asks.map((a) => (
        <div key={a.visit_id} className="m-card stack" style={{ borderColor: "var(--brand)" }}>
          <div>
            <b style={{ fontSize: "1.1rem" }}>{g("جاية", "جاي")} شيفت {dayText(a.starts_at)} الساعة {clock(a.starts_at)}؟</b>
            <div className="small muted">{a.service}{a.district || a.zone ? ` · ${a.district || a.zone}` : ""}{Number(a.sessions) > 1 && a.session_no ? ` · جلسة ${a.session_no} من ${a.sessions}` : ""} · طلب #{a.request_code}</div>
          </div>
          <button className="btn btn-primary m-btn-main" style={{ marginTop: 0 }} disabled={busy} onClick={() => yes(a)}>أيوه، {g("جاية", "جاي")}</button>
          <button className="btn btn-block" disabled={busy} onClick={() => { setReason(""); setNote(""); setMsg(null); setOut(a); }}>مش هقدر</button>
          {rules && <div className="small muted">{lastCallText(a.starts_at, rules.policy) ? <>لو حصل ظرف، لازم {g("تبلّغينا", "تبلّغنا")} قبل <b>{lastCallText(a.starts_at, rules.policy)}</b>.</> : <>باقي أقل من {rules.policy.late_hours} ساعة، فالرجوع من غير عذر بيوقف الطلبات الجديدة.</>}</div>}
          {rules && <details><summary className="small" style={{ cursor: "pointer", padding: "6px 0" }}>قواعد الرجوع في الشيفت</summary><ShiftRules rules={rules} female={female} /></details>}
        </div>
      ))}
      {out && (
        <div className="backdrop sheet-wrap" onClick={() => setOut(null)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label="اعتذار عن الشيفت" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-grip" />
            <h2>إيه السبب؟</h2>
            <div className="j-opts">{REASONS.map((r) => <button key={r.k} className={"btn" + (reason === r.k ? " btn-primary" : "")} aria-pressed={reason === r.k} onClick={() => setReason(r.k)}>{r.label}</button>)}</div>
            <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder={reason === "other" ? "اكتب السبب" : "تفاصيل (اختياري)"} />
            <OutCost startsAt={out.starts_at} rules={rules} />
            {msg?.kind === "danger" && <div className="alert alert-danger">{msg.text}</div>}
            <button className="btn btn-primary m-btn-main" style={{ marginTop: 0 }} disabled={busy || !reason || (reason === "other" && !note.trim())} onClick={no}>{busy ? "بيتبعت..." : "ابعت الاعتذار"}</button>
            <button className="btn btn-ghost" onClick={() => setOut(null)}>رجوع</button>
          </div>
        </div>
      )}
    </>
  );
}
