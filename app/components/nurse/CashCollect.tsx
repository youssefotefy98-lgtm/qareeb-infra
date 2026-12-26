"use client";

import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import { BRAND } from "@/lib/site";

/** At the patient's home: the customer chose to hand the rest to the nurse in cash */
export default function CashCollect({ visitId, left, collected, onDone }: { visitId: string; left: number; collected: number; onDone: () => void }) {
  const supabase = supabaseBrowser();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(left));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);

  async function save() {
    setBusy(true); setMsg(null);
    const { error } = await supabase.rpc("nurse_record_cash", { p_visit: visitId, p_amount: Number(amount) });
    setBusy(false);
    if (error) setMsg({ kind: "danger", text: errorText(error) });
    else { setMsg({ kind: "success", text: `اتسجل ${money(Number(amount))} كاش معاك، وهيتخصم من مستحقاتك في التسوية.` }); setOpen(false); onDone(); }
  }

  return (
    <div className="cash-box">
      {left > 0 ? (
        <div className="small">💰 المتبقي على العميل <b>{money(left)}</b>. الأفضل يحوّله ل{BRAND.ar} من اللينك اللي وصله، ولو أصرّ يدفعلك كاش سجّله هنا.</div>
      ) : (
        <div className="small" style={{ color: "var(--success)" }}>✓ العميل دفع الحساب كامل ل{BRAND.ar}، متاخدش منه فلوس.</div>
      )}
      {collected > 0 && <div className="small muted">سجلت معاك كاش {money(collected)} على الزيارة دي.</div>}
      {left > 0 && !open && <button className="btn btn-sm" style={{ marginTop: 6 }} onClick={() => setOpen(true)}>استلمت كاش من العميل</button>}
      {open && (
        <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: "nowrap" }}>
          <input className="input" type="number" inputMode="numeric" min={1} max={left} value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="المبلغ اللي استلمته" />
          <button className="btn btn-sm btn-primary" disabled={busy || !Number(amount)} onClick={save}>سجّل</button>
          <button className="btn btn-sm btn-ghost" onClick={() => setOpen(false)}>إلغاء</button>
        </div>
      )}
      {msg && <div className={"alert alert-" + msg.kind} style={{ marginTop: 6 }}>{msg.text}</div>}
    </div>
  );
}
