"use client";

import "@/app/journey.css";
import { useEffect, useState } from "react";
import { dateTime } from "@/lib/format";
import NurseDocs from "@/components/nurse/NurseDocs";
import ProfileCard from "@/components/nurse/ProfileCard";
import NurseLocation from "@/components/nurse/NurseLocation";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { money } from "@/lib/format";
import Earnings from "@/components/nurse/Earnings";
import PushCard from "@/components/nurse/PushCard";
import ReferCard from "@/components/nurse/ReferCard";
import ShiftRules, { usePolicy } from "@/components/nurse/ShiftRules";
import type { Summary } from "@/components/nurse/NurseHome";
import LangSwitch from "@/components/LangSwitch";
import { useT } from "@/components/I18n";

const REASONS: Record<string, string> = {
  on_time_complete: "زيارة في ميعادها", late: "تأخير", five_star: "تقييم 5 نجوم", low_rating: "تقييم ضعيف",
  urgent_cover: "غطيت طلب عاجل", violation: "مخالفة", dropout: "رجوع في شيفت من غير عذر", dropout_excused: "العذر اتقبل",
};

export default function NurseAccount() {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const router = useRouter();
  const [s, setS] = useState<Summary | null>(null);
  const rules = usePolicy();
  // the card arrives after the page: go to it then
  useEffect(() => { if (rules && location.hash === "#rules") document.getElementById("rules")?.scrollIntoView(); }, [rules]);
  const [payouts, setPayouts] = useState<{ id: string; period_start: string; period_end: string; gross: number; deductions: number; net: number; status: string; paid_at: string | null }[]>([]);
  const [points, setPoints] = useState<{ id: number; reason: string; points: number; created_at: string }[]>([]);
  useEffect(() => {
    supabase.rpc("my_summary").then(({ data }: { data: Summary[] | null }) => setS(data?.[0] || null));
    supabase.from("payouts").select("id, period_start, period_end, gross, deductions, net, status, paid_at").order("period_start", { ascending: false }).limit(12)
      .then(({ data }: { data: typeof payouts | null }) => setPayouts(data || []));
    supabase.from("points_ledger").select("id, reason, points, created_at").order("created_at", { ascending: false }).limit(20)
      .then(({ data }: { data: typeof points | null }) => setPoints(data || []));
  }, [supabase]);

  async function logout() {
    await supabase.auth.signOut();
    // unsent visit reports hold patient details; they don't stay for the next person on this phone
    try { Object.keys(localStorage).filter((k) => k.startsWith("qareeb-report-")).forEach((k) => localStorage.removeItem(k)); } catch { /* storage off */ }
    router.replace("/nurse/login");
    router.refresh();
  }

  return (
    <>
      <header className="m-head"><LangSwitch className="lang-switch on-dark" /><h1>{s?.full_name || t("حسابي")}</h1><div className="sub">{t("{x}{x2} نقطة", { x: s?.rating ? `⭐ ${s.rating} · ` : "", x2: s?.points ?? 0 })}</div></header>
      <div className="m-body">
        <ProfileCard />
        <NurseDocs />
        <div id="home"><NurseLocation /></div>
        <Earnings s={s} />
        {payouts.length > 0 && (
          <div className="m-card">
            <b>{t("القبض")}</b>
            {payouts.map((p) => (
              <div key={p.id} className="row-between" style={{ padding: "8px 0", borderBottom: "1px solid var(--border)" }}>
                <div className="small">{p.period_start} ← {p.period_end}{Number(p.deductions) > 0 && <div className="muted">{t("اتخصم {deductions} (كاش معاك وخصومات)", { deductions: money(p.deductions) })}</div>}</div>
                <div style={{ textAlign: "end" }}><b>{money(p.net)}</b><div className={"small " + (p.status === "paid" ? "" : "muted")}>{p.status === "paid" ? t("✓ اتقبض") : t("لسه")}</div></div>
              </div>
            ))}
          </div>
        )}
        <div className="m-card">
          <b>{t("النقاط")}</b>
          <div className="small muted" style={{ marginTop: 4 }}>
            {t("النقاط بتزيد لما تلتزم بالميعاد وتكمّل التقرير وتاخد تقييم كويس. كل ما نقاطك تزيد، بتترشح للإدارة الأول في الطلبات الجديدة.")}
          </div>
          {points.map((p) => (
            <div key={p.id} className="row-between small" style={{ padding: "6px 0", borderBottom: "1px solid var(--border)" }}>
              <span>{all(REASONS)[p.reason] || p.reason}<span className="muted"> · {dateTime(p.created_at)}</span></span>
              <b style={{ color: p.points >= 0 ? "var(--success)" : "var(--danger)" }}>{p.points > 0 ? "+" : ""}{p.points}</b>
            </div>
          ))}
        </div>
        {rules && <div className="m-card" id="rules"><h2 style={{ fontSize: 18, marginBottom: 6 }}>{t("قواعد الرجوع في الشيفت")}</h2><ShiftRules rules={rules} female={s?.gender === "female"} /></div>}
        <ReferCard />
        <PushCard always />
        <button className="btn btn-block" onClick={logout}>{t("خروج")}</button>
      </div>
    </>
  );
}
