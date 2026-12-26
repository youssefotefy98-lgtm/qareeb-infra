"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import { BRAND } from "@/lib/site";

type Quote = { paid: number; used: number; fee: number; refund: number; rule: string; done_sessions: number; moving: number };

/** Management cancels a request: who cancelled decides the refund, shown before confirming */
export default function CancelModal({ requestId, code, onClose, onDone }: { requestId: string; code: number; onClose: () => void; onDone: (msg: string) => void }) {
  const supabase = supabaseBrowser();
  const [by, setBy] = useState<"customer" | "qareeb">("customer");
  const [reason, setReason] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    supabase.rpc("refund_quote", { p_request: requestId, p_by: by }).then(({ data }: { data: Quote | null }) => setQuote(data));
  }, [supabase, requestId, by]);

  async function go() {
    setBusy(true); setErr("");
    const { data, error } = await supabase.rpc("cancel_request", { p_request: requestId, p_by: by, p_reason: reason });
    setBusy(false);
    if (error) { setErr(errorText(error)); return; }
    const r = Number((data as Quote | null)?.refund || 0);
    onDone(r > 0 ? `الطلب اتلغى. مستحق للعميل ${money(r)}، رجّعهم خلال 7 أيام وسجّل الاسترجاع من قسم الدفع.` : "الطلب اتلغى.");
  }

  return (
    <div className="backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal card card-pad stack" style={{ width: "min(480px, 100%)" }} onClick={(e) => e.stopPropagation()}>
        <h2>إلغاء طلب #{code}</h2>
        <div className="field"><label>مين اللي لغى؟</label>
          <div className="grid-2">
            <button className={"btn" + (by === "customer" ? " btn-primary" : "")} onClick={() => setBy("customer")}>العميل</button>
            <button className={"btn" + (by === "qareeb" ? " btn-primary" : "")} onClick={() => setBy("qareeb")}>{BRAND.ar} (مالقيناش ممرض، تأخير...)</button>
          </div></div>
        <div className="field"><label>السبب</label>
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="بيتسجل وبيظهر في سجل النشاط" /></div>
        {quote && (
          <div className="card card-pad" style={{ background: "var(--surface-sunken, #EEF2F1)" }}>
            <div className="small">{quote.rule}</div>
            <div className="price-row"><span>العميل دفع</span><span>{money(quote.paid)}</span></div>
            {Number(quote.used) > 0 && <div className="price-row"><span>جلسات اتنفذت ({quote.done_sessions})</span><span>-{money(quote.used)}</span></div>}
            {Number(quote.fee) > 0 && <div className="price-row"><span>رسوم مشوار</span><span>-{money(quote.fee)}</span></div>}
            <div className="price-row total"><span>يرجع للعميل</span><span>{money(quote.refund)}</span></div>
          </div>
        )}
        {err && <div className="alert alert-danger small">{err}</div>}
        <div className="grid-2">
          <button className="btn" onClick={onClose}>رجوع</button>
          <button className="btn btn-danger" disabled={busy || !reason.trim()} onClick={go}>{busy ? "..." : "ألغي الطلب"}</button>
        </div>
      </div>
    </div>
  );
}
