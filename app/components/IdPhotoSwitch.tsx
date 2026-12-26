"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";

/** The owner's switch: ask for the customer's ID photo on 12 and 24-hour shifts, or not at all */
export default function IdPhotoSwitch() {
  const supabase = supabaseBrowser();
  const [d, setD] = useState<{ on: boolean; is_owner: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("id_photo_mode");
    if (error) setError(errorText(error)); else setD(data as { on: boolean; is_owner: boolean });
  }, [supabase]);
  useEffect(() => { load(); }, [load]);
  async function turn(on: boolean) {
    setBusy(true); setError("");
    const { error } = await supabase.rpc("set_id_photo_mode", { p_on: on });
    if (error) setError(errorText(error)); else await load();
    setBusy(false);
  }
  if (!d) return error ? <div className="alert alert-danger" style={{ marginBottom: 12 }}>{error}</div> : null;
  return (
    <section className="card card-pad stack" style={{ marginBottom: 16, gap: 8 }} aria-label="طلب صورة البطاقة">
      <div className="row"><b>طلب صورة بطاقة العميل</b>
        {[true, false].map((on) => <button key={String(on)} aria-pressed={d.on === on} className={"btn btn-sm" + (d.on === on ? " btn-primary" : "")} disabled={busy || (!d.is_owner && d.on !== on)} onClick={() => d.on !== on && turn(on)}>{on ? "شغال" : "متوقف"}</button>)}
      </div>
      <div className="small muted">{d.on ? "بتتطلب من العميل في شيفتات 12 و24 ساعة." : "مش بتتطلب من أي عميل. الصور اللي وصلت قبل كده لسه محفوظة في طلباتها."}{!d.is_owner && " التغيير للمدير بس."}</div>
      {error && <div className="alert alert-danger" role="alert">{error}</div>}
    </section>
  );
}
