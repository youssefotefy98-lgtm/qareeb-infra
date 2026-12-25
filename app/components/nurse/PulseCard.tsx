"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";

/** Once a month: one question about working with us. Management sees the answer with the nurse's name, and the card says so. */
export default function PulseCard({ female }: { female: boolean }) {
  const supabase = supabaseBrowser();
  const [due, setDue] = useState(false);
  const [score, setScore] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  const [state, setState] = useState<"ask" | "busy" | "done">("ask");
  const [error, setError] = useState("");
  useEffect(() => { supabase.rpc("my_pulse_due").then(({ data }: { data: boolean | null }) => setDue(!!data)); }, [supabase]);
  if (!due) return null;
  if (state === "done") return <div className="alert alert-success">وصلنا رأيك، شكراً 💚{Number(score) <= 6 ? " هنكلمك قريب عشان نفهم أكتر." : ""}</div>;

  async function send() {
    setState("busy"); setError("");
    const { error } = await supabase.rpc("submit_pulse", { p_score: score, p_comment: comment || null });
    if (error) { setError(errorText(error)); setState("ask"); } else setState("done");
  }
  return (
    <div className="m-card stack">
      <b>{female ? "ترشّحي" : "ترشّح"} الشغل معانا لزميل؟</b>
      <div className="pulse" role="group" aria-label="من 0 لـ 10">
        {Array.from({ length: 11 }, (_, i) => <button key={i} type="button" aria-pressed={score === i} onClick={() => setScore(i)}>{i}</button>)}
      </div>
      <div className="row-between small muted"><span>0 = لأ خالص</span><span>10 = أكيد</span></div>
      {score !== null && (
        <>
          <textarea className="textarea" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} aria-label="إيه أكتر حاجة نحسّنها؟" placeholder="إيه أكتر حاجة نحسّنها؟ (اختياري)" />
          <button className="btn btn-primary" disabled={state === "busy"} onClick={send}>{state === "busy" ? "بيتبعت..." : "ابعت"}</button>
        </>
      )}
      {error && <div className="alert alert-danger small">{error}</div>}
      <div className="small muted">الإدارة بتشوف ردك باسمك عشان تحل المشكلة، ومش بيأثر على نقاطك ولا طلباتك.</div>
    </div>
  );
}
