"use client";

import { useEffect, useState } from "react";
import { clock, dayText } from "@/lib/journey";
import Link from "@/components/LangLink";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useT } from "@/components/I18n";

/** Home banner until the nurse accepts the freelance agreement */
export default function ContractBanner() {
  const { t } = useT();
  const supabase = supabaseBrowser();
  const [need, setNeed] = useState(false);
  const [s, setS] = useState<{ paused_until: string | null; paused_hold: boolean; terms_live: boolean; terms_at: string | null } | null>(null);
  useEffect(() => {
    supabase.from("nurses").select("contract_accepted_at").maybeSingle()
      .then(({ data }: { data: { contract_accepted_at: string | null } | null }) => setNeed(!!data && !data.contract_accepted_at));
    supabase.rpc("my_standing").then(({ data }: { data: typeof s }) => setS(data));
  }, [supabase]);
  if (!need && s && (s.paused_hold || s.paused_until)) return (
    <div className="alert alert-warning">⏸️ <b>{t("الطلبات الجديدة واقفة عندك")}</b>{" "}{t("{x}، بسبب رجوع في شيفت من غير عذر. زياراتك المؤكدة زي ما هي.", { x: s.paused_hold ? t("لحد ما الإدارة تكلمك") : t("لحد {x} الساعة {x2}", { x: dayText(s.paused_until!), x2: clock(s.paused_until!) }) })}</div>
  );
  if (!need && s?.terms_live && !s.terms_at) return (
    <Link href="/nurse/contract" className="alert alert-warning" style={{ display: "block", color: "inherit" }}>📝 <b>{t("فيه بند جديد في العقد")}</b>{" "}{t("عن الرجوع في الشيفت المؤكد.")}{" "}<u>{t("اقراه ووافق عليه")}</u></Link>
  );
  if (!need) return null;
  return (
    <Link href="/nurse/contract" className="alert alert-warning" style={{ display: "block", color: "inherit" }}>
      📝 <b>{t("وافق على عقد العمل الحر")}</b>{" "}{t("عشان تبدأ تستقبل طلبات.")}{" "}<u>{t("اقرا العقد")}</u>
    </Link>
  );
}
