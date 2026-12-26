"use client";

import "@/app/providers.css";
import Link from "@/components/LangLink";
import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { clock, dayText } from "@/lib/journey";
import type { Provider } from "@/lib/providers";
import type { Slot } from "@/lib/availability";
import { useT } from "@/components/I18n";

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
  const { t } = useT();
  const supabase = supabaseBrowser();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const g = (a: string, b: string) => (female ? a : b);
  if (!p.steps.docs) return null;
  if (p.days_next_7 === 0) return (
    <Link href="/nurse/availability" className="alert alert-warning" style={{ display: "block", color: "inherit" }}>
      <b>{t(g("سجّلي أيامك عشان العملاء يختاروكي", "سجّل أيامك عشان العملاء يختاروك"))}</b>
      <div className="small">{t(g("مفيش أيام متسجلة الأسبوع ده. اعملي جدول ثابت مرة واحدة وهو يتكرر لوحده.", "مفيش أيام متسجلة الأسبوع ده. اعمل جدول ثابت مرة واحدة وهو يتكرر لوحده."))}</div>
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
      <b>{p.fresh ? t("جدولك لسه زي ما هو؟") : t("العملاء مش شايفينك دلوقتي")}</b>
      <div className="small">{p.fresh ? t("من غير تأكيد، هتختفي من اختيارات العملاء {day}.", { day: dayText(p.fresh_until!) }) : t(g("إتاحتك ماتأكدتش من أسبوع. لو لسه زي ما هي أكّديها وهتظهري على طول.", "إتاحتك ماتأكدتش من أسبوع. لو لسه زي ما هي أكّدها وهتظهر على طول."))}</div>
      <div className="grid-2" style={{ marginTop: 10 }}>
        <button className="btn btn-primary" disabled={busy} onClick={confirm}>{busy ? "..." : t("أيوه، زي ما هو")}</button>
        <Link className="btn" href="/nurse/availability">{t(g("عدّلي الأيام", "عدّل الأيام"))}</Link>
      </div>
      {error && <div className="small" style={{ marginTop: 6 }}>{error}</div>}
    </div>
  );
}

/** The switch for urgent visits. It ends by itself, so nobody stays "free" by mistake */
export default function PresenceCard({ p, female, onDone }: { p: Presence; female: boolean; onDone: () => void }) {
  const { t } = useT();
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
        <b style={{ fontSize: 17 }}>{live ? t(g("إنتي متاحة دلوقتي لحد {until}", "إنت متاح دلوقتي لحد {until}"), { until: clock(p.online_until!) }) : t(g("فاضية تنزلي زيارة دلوقتي؟", "فاضي تنزل زيارة دلوقتي؟"))}</b>
        <div className="small muted">{live ? t(g("بتظهري الأول للعملاء اللي عايزين زيارة سريعة. لو جالك طلب وماردّتيش، بيتقفل لوحده.", "بتظهر الأول للعملاء اللي عايزين زيارة سريعة. لو جالك طلب وماردّتش، بيتقفل لوحده.")) : t(g("اختاري لحد إمتى، وهتظهري الأول للطلبات السريعة.", "اختار لحد إمتى، وهتظهر الأول للطلبات السريعة."))}</div>
      </div>
      {live
        ? <div className="grid-2"><button className="btn" disabled={busy} onClick={() => set(2)}>{t("خليها ساعتين كمان")}</button><button className="btn" disabled={busy} onClick={() => set(0)}>{t(g("مش فاضية", "مش فاضي"))}</button></div>
        : <div className="on-hours">{[[2, t("ساعتين")], [4, t("4 ساعات")], [8, t("8 ساعات")]].map(([h, l]) => <button key={h} className="btn" disabled={busy} onClick={() => set(Number(h))}>{l}</button>)}</div>}
      {error && <div className="alert alert-danger small">{error}</div>}
    </div>
  );
}
