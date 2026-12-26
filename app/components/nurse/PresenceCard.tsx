"use client";

import "@/app/providers.css";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { clock, dayText } from "@/lib/journey";
import type { Provider } from "@/lib/providers";
import type { Slot } from "@/lib/availability";

export type Presence = {
  card: Provider; online_until: string | null; confirmed_at: string | null; fresh: boolean; fresh_until: string | null; days_next_7: number;
  weekly: { weekday: number; quick_slots: Slot[]; shift_12: boolean; shift_24: boolean }[];
  chosen_offers: string[]; times_chosen: number; years: number | null; experience: "missing" | "pending" | "verified";
  steps: Record<"docs" | "photo" | "experience" | "home" | "schedule", boolean>;
};

export function usePresence() {
  const supabase = supabaseBrowser();
  const [p, setP] = useState<Presence | null>(null);
  const reload = useCallback(async () => { const { data } = await supabase.rpc("my_presence"); setP((data as Presence) || null); }, [supabase]);
  useEffect(() => { reload(); }, [reload]);
  return { p, reload };
}

/** "Your schedule is the same this week?": families only see a schedule confirmed in the last days */
export function ConfirmSchedule({ p, female, onDone }: { p: Presence; female: boolean; onDone: () => void }) {
  const supabase = supabaseBrowser();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const g = (a: string, b: string) => (female ? a : b);
  if (!p.steps.docs) return null;
  if (p.days_next_7 === 0) return (
    <Link href="/nurse/availability" className="alert alert-warning" style={{ display: "block", color: "inherit" }}>
      <b>{g("سجّلي", "سجّل")} أيامك عشان العملاء {g("يختاروكي", "يختاروك")}</b>
      <div className="small">مفيش أيام متسجلة الأسبوع ده. {g("اعملي", "اعمل")} جدول ثابت مرة واحدة وهو يتكرر لوحده.</div>
    </Link>
  );
  const left = p.fresh_until ? (new Date(p.fresh_until).getTime() - Date.now()) / 86400000 : 0;
  if (p.fresh && left > 3) return null;
  async function confirm() {
    setBusy(true); setError("");
    const { error } = await supabase.rpc("confirm_my_availability");
    setBusy(false);
    if (error) setError(errorText(error)); else onDone();
  }
  return (
    <div className={"alert " + (p.fresh ? "alert-info" : "alert-danger")}>
      <b>{p.fresh ? "جدولك لسه زي ما هو؟" : "العملاء مش شايفينك دلوقتي"}</b>
      <div className="small">{p.fresh ? `من غير تأكيد، هتختفي من اختيارات العملاء ${dayText(p.fresh_until!)}.` : `إتاحتك ماتأكدتش من أسبوع. لو لسه زي ما هي ${g("أكّديها", "أكّدها")} و${g("هتظهري", "هتظهر")} على طول.`}</div>
      <div className="grid-2" style={{ marginTop: 10 }}>
        <button className="btn btn-primary" disabled={busy} onClick={confirm}>{busy ? "..." : "أيوه، زي ما هو"}</button>
        <Link className="btn" href="/nurse/availability">{g("عدّلي", "عدّل")} الأيام</Link>
      </div>
      {error && <div className="small" style={{ marginTop: 6 }}>{error}</div>}
    </div>
  );
}

/** The switch for urgent visits. It ends by itself, so nobody stays "free" by mistake */
export default function PresenceCard({ p, female, onDone }: { p: Presence; female: boolean; onDone: () => void }) {
  const supabase = supabaseBrowser();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const g = (a: string, b: string) => (female ? a : b);
  if (!p.steps.docs) return null;
  async function set(hours: number) {
    setBusy(true); setError("");
    const { error } = await supabase.rpc("set_my_online", { p_hours: hours });
    setBusy(false);
    if (error) setError(errorText(error)); else onDone();
  }
  const live = !!p.online_until;
  return (
    <div className={"m-card on-card stack" + (live ? " live" : "")} style={{ gap: 10 }}>
      <div>
        <b style={{ fontSize: 17 }}>{live ? `${g("إنتي متاحة", "إنت متاح")} دلوقتي لحد ${clock(p.online_until!)}` : `${g("فاضية تنزلي", "فاضي تنزل")} زيارة دلوقتي؟`}</b>
        <div className="small muted">{live ? `${g("بتظهري", "بتظهر")} أول واحد للعملاء اللي عايزين زيارة سريعة. لو جالك طلب وماردّتش${g("ي", "")}، بيتقفل لوحده.` : `اختار${g("ي", "")} لحد إمتى، و${g("هتظهري", "هتظهر")} أول واحد للطلبات السريعة.`}</div>
      </div>
      {live
        ? <div className="grid-2"><button className="btn" disabled={busy} onClick={() => set(2)}>خليها ساعتين كمان</button><button className="btn" disabled={busy} onClick={() => set(0)}>مش {g("فاضية", "فاضي")}</button></div>
        : <div className="on-hours">{[[2, "ساعتين"], [4, "4 ساعات"], [8, "8 ساعات"]].map(([h, l]) => <button key={h} className="btn" disabled={busy} onClick={() => set(Number(h))}>{l}</button>)}</div>}
      {error && <div className="alert alert-danger small">{error}</div>}
    </div>
  );
}
