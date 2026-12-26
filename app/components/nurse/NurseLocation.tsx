"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { DISTRICTS } from "@/lib/districts";
import { useT } from "@/components/I18n";

/** Where the nurse lives: requests go to the nearest nurses first */
export default function NurseLocation({ compact = false }: { compact?: boolean }) {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [has, setHas] = useState<boolean | null>(null);
  const [district, setDistrict] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      const { data } = await supabase.from("nurses").select("home_lat, home_district").eq("profile_id", user?.id).single();
      setHas(!!(data as { home_lat: number | null } | null)?.home_lat);
      setDistrict((data as { home_district: string | null } | null)?.home_district || "");
    })();
  }, [supabase]);

  function save() {
    if (!navigator.geolocation) { setMsg({ kind: "danger", text: t("الموبايل ده مش بيدعم تحديد المكان") }); return; }
    setBusy(true); setMsg(null);
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const { error } = await supabase.rpc("set_my_home", { p_lat: pos.coords.latitude, p_lng: pos.coords.longitude, p_district: district || null });
      setBusy(false);
      if (error) setMsg({ kind: "danger", text: errorText(error) });
      else { setHas(true); setMsg({ kind: "success", text: t("اتحفظ ✓ هتوصلك الطلبات القريبة منك الأول.") }); }
    }, () => { setBusy(false); setMsg({ kind: "danger", text: t("اسمح للتطبيق يعرف مكانك من إعدادات الموبايل، وانت في البيت.") }); },
    { enableHighAccuracy: true, timeout: 15000 });
  }

  if (has === null || (compact && has)) return null;
  return (
    <div className={compact ? "alert alert-warning" : "m-card stack"}>
      <b>{t("📍 مكان سكنك")}</b>
      <div className="small">{has ? t("متحدد. لو عزّلت حدّثه.") : t("حدده وانت في البيت، عشان نبعتلك الطلبات القريبة منك الأول.")}</div>
      {!compact && (
        <input className="input" list="nurse-districts" value={district} onChange={(e) => setDistrict(e.target.value)} placeholder={t("الحي (مثلاً: المعادي)")} />
      )}
      <datalist id="nurse-districts">{all(DISTRICTS).map((d) => <option key={d} value={d} />)}</datalist>
      {compact ? <a className="btn btn-sm" href="/nurse/account#home">{t("حدده دلوقتي")}</a> :
        <button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? t("بيحدد...") : has ? t("حدّث مكاني") : t("أنا في البيت، حدد مكاني")}</button>}
      {msg && <div className={"alert alert-" + msg.kind + " small"}>{msg.text}</div>}
    </div>
  );
}
