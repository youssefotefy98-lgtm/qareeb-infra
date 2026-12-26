"use client";

import { useEffect, useState } from "react";
import { enablePush, pushState, PushState } from "@/lib/push-client";
import { errorText } from "@/lib/format";
import { useT } from "@/components/I18n";

export default function PushCard({ always = false }: { always?: boolean }) {
  const { t } = useT();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => { pushState().then(setState).catch(() => setState("unsupported")); }, []);

  if (!state || (state === "on" && !always)) return null;

  async function turnOn() {
    setBusy(true); setError("");
    try { setState(await enablePush()); } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }

  if (state === "on") return <div className="alert alert-success">{t("الإشعارات شغالة على الجهاز ده ✓")}</div>;

  return (
    <div className="m-card" style={{ borderColor: "var(--warning)", background: "var(--warning-tint)" }}>
      <b>{t("شغّل الإشعارات عشان الطلبات توصلك")}</b>
      {state === "off" && (
        <>
          <div className="small" style={{ margin: "4px 0 10px" }}>{t("من غيرها هتعرف بالطلب متأخر، ويوصلك واتساب بعد نص ساعة.")}</div>
          <button className="btn btn-primary btn-block" disabled={busy} onClick={turnOn}>{busy ? "..." : t("شغّل الإشعارات")}</button>
        </>
      )}
      {state === "ios-needs-install" && (
        <div className="small" style={{ marginTop: 4 }}>
          {t("على الآيفون: اضغط زرار المشاركة")}{" "}<b>⎋</b>{" "}{t("تحت، واختار")}{" "}<b>{t("\"إضافة إلى الشاشة الرئيسية\"")}</b>{t("، وافتح {brand} من الأيقونة، وبعدين شغّل الإشعارات من هنا.")}
        </div>
      )}
      {state === "denied" && (
        <div className="small" style={{ marginTop: 4 }}>{t("الإشعارات مقفولة للموقع ده. افتح إعدادات المتصفح ← الإشعارات، واسمح لـ {brand}، وبعدين ارجع هنا.")}</div>
      )}
      {state === "unsupported" && <div className="small" style={{ marginTop: 4 }}>{t("المتصفح ده مش بيدعم الإشعارات. افتح اللينك من Chrome على أندرويد أو Safari على آيفون.")}</div>}
      {error && <div className="alert alert-danger" style={{ marginTop: 8 }}>{error}</div>}
    </div>
  );
}
