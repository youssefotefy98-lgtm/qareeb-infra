"use client";

import { useEffect, useState } from "react";
import { enablePush, pushState, PushState } from "@/lib/push-client";
import { errorText } from "@/lib/format";
import { BRAND } from "@/lib/site";

export default function PushCard({ always = false }: { always?: boolean }) {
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

  if (state === "on") return <div className="alert alert-success">الإشعارات شغالة على الجهاز ده ✓</div>;

  return (
    <div className="m-card" style={{ borderColor: "var(--warning)", background: "var(--warning-tint)" }}>
      <b>شغّل الإشعارات عشان الطلبات توصلك</b>
      {state === "off" && (
        <>
          <div className="small" style={{ margin: "4px 0 10px" }}>من غيرها هتعرف بالطلب متأخر، ويوصلك واتساب بعد نص ساعة.</div>
          <button className="btn btn-primary btn-block" disabled={busy} onClick={turnOn}>{busy ? "..." : "شغّل الإشعارات"}</button>
        </>
      )}
      {state === "ios-needs-install" && (
        <div className="small" style={{ marginTop: 4 }}>
          على الآيفون: اضغط زرار المشاركة <b>⎋</b> تحت، واختار <b>&quot;إضافة إلى الشاشة الرئيسية&quot;</b>، وافتح {BRAND.ar} من الأيقونة، وبعدين شغّل الإشعارات من هنا.
        </div>
      )}
      {state === "denied" && (
        <div className="small" style={{ marginTop: 4 }}>الإشعارات مقفولة للموقع ده. افتح إعدادات المتصفح ← الإشعارات، واسمح لـ {BRAND.ar}، وبعدين ارجع هنا.</div>
      )}
      {state === "unsupported" && <div className="small" style={{ marginTop: 4 }}>المتصفح ده مش بيدعم الإشعارات. افتح اللينك من Chrome على أندرويد أو Safari على آيفون.</div>}
      {error && <div className="alert alert-danger" style={{ marginTop: 8 }}>{error}</div>}
    </div>
  );
}
