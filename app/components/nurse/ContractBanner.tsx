"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Home banner until the nurse accepts the freelance agreement */
export default function ContractBanner() {
  const supabase = supabaseBrowser();
  const [need, setNeed] = useState(false);
  useEffect(() => {
    supabase.from("nurses").select("contract_accepted_at").maybeSingle()
      .then(({ data }: { data: { contract_accepted_at: string | null } | null }) => setNeed(!!data && !data.contract_accepted_at));
  }, [supabase]);
  if (!need) return null;
  return (
    <Link href="/nurse/contract" className="alert alert-warning" style={{ display: "block", color: "inherit" }}>
      📝 <b>وافق على عقد العمل الحر</b> عشان تبدأ تستقبل طلبات. <u>اقرا العقد</u>
    </Link>
  );
}
