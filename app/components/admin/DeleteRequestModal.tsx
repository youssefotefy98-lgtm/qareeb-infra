"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import { useT } from "@/components/I18n";
import { trMessage } from "@/lib/i18n";

type Check = { blocked: string | null; paid: number; visits_done: number; customer: string | null; other_requests: number };

/** Owner only: deletes a request for good, after showing what goes with it. A real request is cancelled instead. */
export default function DeleteRequestModal({ requestId, code, onClose, onDone }: { requestId: string; code: number; onClose: () => void; onDone: () => void }) {
  const { t } = useT();
  const supabase = supabaseBrowser();
  const [check, setCheck] = useState<Check | null>(null);
  const [withCustomer, setWithCustomer] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    supabase.rpc("request_delete_check", { p_request: requestId }).then(({ data, error }: { data: Check | null; error: unknown }) => {
      if (error) setErr(errorText(error)); else setCheck(data);
    });
  }, [supabase, requestId]);

  async function go() {
    setBusy(true); setErr("");
    try {
      const res = await fetch("/api/admin/requests", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: requestId, with_customer: withCustomer }) });
      const j = await res.json();
      if (res.ok) { onDone(); return; }
      setErr(j.error || t("حصلت مشكلة، جرّب تاني"));
    } catch (e) { setErr(errorText(e)); }
    setBusy(false);
  }

  return (
    <div className="backdrop" role="dialog" aria-modal="true" aria-label={t("مسح طلب #{code}", { code })} onClick={onClose}>
      <div className="modal card card-pad stack" style={{ width: "min(480px, 100%)" }} onClick={(e) => e.stopPropagation()}>
        <h2>{t("مسح طلب #{code} نهائي", { code })}</h2>
        {!check && !err && <div className="muted">{t("بيراجع الطلب...")}</div>}
        {check?.blocked && <div className="alert alert-warning">{trMessage(check.blocked)}</div>}
        {check && !check.blocked && (
          <>
            <div>{t("الطلب هيتشال بكل اللي عليه: الزيارات والعروض والمدفوعات والصور. مفيش رجوع بعد كده، والعميل والممرض مش هيوصلهم أي رسالة.")}</div>
            {(Number(check.paid) > 0 || check.visits_done > 0) && (
              <div className="alert alert-danger small">
                {t("{x} لو ده طلب حقيقي، سيبه.", { x: [Number(check.paid) > 0 && t("الطلب ده عليه {x} مدفوعة، وهتتشال من الحسابات والتقارير.", { x: money(check.paid) }), check.visits_done > 0 && t("فيه زيارة خلصت، وأجر الممرض عنها هيتشال.")].filter(Boolean).join(" ") })}
              </div>
            )}
            {check.other_requests === 0
              ? <label className="row"><input type="checkbox" checked={withCustomer} onChange={(e) => setWithCustomer(e.target.checked)} />{t("امسح ملف العميل {customer} والمريض كمان", { customer: check.customer })}</label>
              : <div className="small muted">{t("ملف العميل {customer} هيفضل، عشان عليه طلبات تانية.", { customer: check.customer })}</div>}
            <div className="field"><label htmlFor="del-code">{t("اكتب رقم الطلب {code} للتأكيد", { code })}</label>
              <input id="del-code" className="input" inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value)} /></div>
          </>
        )}
        {err && <div className="alert alert-danger small">{err}</div>}
        <div className="grid-2">
          <button className="btn" onClick={onClose}>{t("رجوع")}</button>
          {!check?.blocked && <button className="btn btn-danger" disabled={busy || !check || typed.trim() !== String(code)} onClick={go}>{busy ? t("بيمسح...") : t("امسح نهائي")}</button>}
        </div>
      </div>
    </div>
  );
}
