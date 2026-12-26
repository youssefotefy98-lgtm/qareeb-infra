"use client";

import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import { useT } from "@/components/I18n";

/** At the patient's home: the family handed the nurse cash. What the client paid or owes is never sent to this app */
export default function CashCollect({ visitId, collected, onDone }: { visitId: string; collected: number; onDone: () => void }) {
  const { t } = useT();
  const supabase = supabaseBrowser();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);

  async function save() {
    setBusy(true); setMsg(null);
    const { error } = await supabase.rpc("nurse_record_cash", { p_visit: visitId, p_amount: Number(amount) });
    setBusy(false);
    if (error) setMsg({ kind: "danger", text: errorText(error) });
    else { setMsg({ kind: "success", text: t("اتسجل {x} كاش معاك، وهيتخصم من مستحقاتك في التسوية.", { x: money(Number(amount)) }) }); setOpen(false); onDone(); }
  }

  return (
    <div className="cash-box">
      <div className="small">{t("💰 الدفع ل{brand} مباشرة. ماتطلبش كاش، ولو الأسرة احتاجت تدفعلك كاش سجّل اللي استلمته هنا.")}</div>
      {collected > 0 && <div className="small muted">{t("سجلت معاك كاش {collected} على الزيارة دي.", { collected: money(collected) })}</div>}
      {!open && <button className="btn btn-sm" style={{ marginTop: 6 }} onClick={() => setOpen(true)}>{t("استلمت كاش من العميل")}</button>}
      {open && (
        <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: "nowrap" }}>
          <input className="input" type="number" inputMode="numeric" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} aria-label={t("المبلغ اللي استلمته")} />
          <button className="btn btn-sm btn-primary" disabled={busy || !Number(amount)} onClick={save}>{t("سجّل")}</button>
          <button className="btn btn-sm btn-ghost" onClick={() => setOpen(false)}>{t("إلغاء")}</button>
        </div>
      )}
      {msg && <div className={"alert alert-" + msg.kind} style={{ marginTop: 6 }}>{msg.text}</div>}
    </div>
  );
}
