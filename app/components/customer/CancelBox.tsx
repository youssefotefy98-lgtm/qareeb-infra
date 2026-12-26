"use client";

import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import { useT } from "@/components/I18n";

export type Quote = { paid: number; used: number; fee: number; refund: number; rule: string; done_sessions: number };

/** Tracking page: cancel before the nurse sets off, showing up front what comes back */
export default function CancelBox({ token, quote, isPackage, onDone }: { token: string; quote: Quote | null; isPackage: boolean; onDone: () => void }) {
  const { t } = useT();
  const supabase = supabaseBrowser();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function cancel() {
    setBusy(true); setErr("");
    const { error } = await supabase.rpc("public_cancel", { p_token: token, p_reason: reason || null });
    setBusy(false);
    if (error) setErr(errorText(error)); else onDone();
  }

  if (!open) {
    return <button className="btn btn-ghost btn-sm" style={{ alignSelf: "center" }} onClick={() => setOpen(true)}>{isPackage ? t("عايز توقف الباقة؟") : t("عايز تلغي الطلب؟")}</button>;
  }
  return (
    <div className="m-card stack">
      <b>{isPackage ? t("إيقاف الباقة") : t("إلغاء الطلب")}</b>
      <div className="small">{quote?.rule}.</div>
      {quote && Number(quote.paid) > 0 && (
        <div className="price-row total" style={{ borderTop: 0, marginTop: 0 }}><span>{t("هيرجعلك")}</span><span>{money(quote.refund)}</span></div>
      )}
      {quote && Number(quote.paid) > 0 && <div className="small muted">{t("خلال 7 أيام بنفس طريقة الدفع.")}</div>}
      <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("السبب (اختياري، بيساعدنا نتحسن)")} />
      <div className="grid-2">
        <button className="btn" onClick={() => setOpen(false)}>{t("رجوع")}</button>
        <button className="btn btn-danger" disabled={busy} onClick={cancel}>{busy ? "..." : t("أكّد الإلغاء")}</button>
      </div>
      {err && <div className="alert alert-danger small">{err}</div>}
    </div>
  );
}
