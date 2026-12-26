"use client";

import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { useT } from "@/components/I18n";

const REASONS = ["المريض حالته اتدهورت", "مشكلة مع حد في البيت", "حاسس إني مش في أمان", "حاجة تانية"];

/** Red button on an active visit: call 123 first, then tell management in one tap. */
export default function EmergencyButton({ visitId, adminPhone }: { visitId: string; adminPhone?: string | null }) {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");

  async function send() {
    setState("sending"); setError("");
    const { error } = await supabase.rpc("report_emergency", { p_visit: visitId, p_note: [reason, note].filter(Boolean).join(" — ") || null });
    if (error) { setError(errorText(error)); setState("idle"); } else setState("sent");
  }

  return (
    <>
      <button className="btn btn-block btn-danger" style={{ marginTop: 8 }} onClick={() => setOpen(true)}>{t("🚨 طوارئ")}</button>
      {open && (
        <div className="backdrop" onClick={() => setOpen(false)}>
          <div className="card card-pad modal stack" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
            <h2>{t("طوارئ")}</h2>
            <a href="tel:123" className="btn m-btn-main btn-danger-solid">{t("📞 لو المريض في خطر: كلم الإسعاف 123")}</a>
            {state === "sent" ? (
              <div className="alert alert-success">{t("الإدارة اتبلغت وهتكلمك حالاً.")}{adminPhone && <>{" "}{t("لو محدش كلمك")}{" "}<a href={`tel:${adminPhone}`}><b>{t("كلم الإدارة")}</b></a>.</>}</div>
            ) : (
              <>
                <div className="small muted">{t("وبعدها بلّغ الإدارة، هيوصلهم واتساب فوراً:")}</div>
                <div className="grid-2">
                  {all(REASONS).map((r) => (
                    <button key={r} type="button" className={"btn btn-sm" + (reason === r ? " btn-primary" : "")} onClick={() => setReason(r)}>{r}</button>
                  ))}
                </div>
                <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("تفاصيل سريعة (اختياري)")} />
                {error && <div className="alert alert-danger small">{error}</div>}
                <button className="btn btn-primary m-btn-main" disabled={state === "sending"} onClick={send}>{state === "sending" ? t("بيبعت...") : t("بلّغ الإدارة")}</button>
              </>
            )}
            <button className="btn btn-ghost" onClick={() => setOpen(false)}>{t("إغلاق")}</button>
          </div>
        </div>
      )}
    </>
  );
}
