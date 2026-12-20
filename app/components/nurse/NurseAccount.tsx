"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { money } from "@/lib/format";
import PushCard from "@/components/nurse/PushCard";
import type { Summary } from "@/components/nurse/NurseHome";

export default function NurseAccount() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const [s, setS] = useState<Summary | null>(null);
  useEffect(() => { supabase.rpc("my_summary").then(({ data }: { data: Summary[] | null }) => setS(data?.[0] || null)); }, [supabase]);

  async function logout() {
    await supabase.auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <>
      <header className="m-head"><h1>{s?.full_name || "حسابي"}</h1><div className="sub">{s?.rating ? `⭐ ${s.rating} · ` : ""}{s?.points ?? 0} نقطة</div></header>
      <div className="m-body">
        <div className="m-card">
          <div className="small muted">الدورة الحالية (القبض كل أسبوعين)</div>
          <div className="small">{s?.cycle_start} ← {s?.cycle_end}</div>
          <div className="row-between" style={{ marginTop: 10 }}>
            <div><div className="small muted">مستحقك</div><div className="big">{money(s?.cycle_earnings ?? 0)}</div></div>
            <div style={{ textAlign: "left" }}><div className="small muted">زيارات خلصت</div><div className="big">{s?.cycle_visits ?? 0}</div></div>
          </div>
        </div>
        <div className="m-card">
          <b>النقاط</b>
          <div className="small muted" style={{ marginTop: 4 }}>
            النقاط بتزيد لما تلتزم بالميعاد وتكمّل التقرير وتاخد تقييم كويس. كل ما نقاطك تزيد، بتترشح للإدارة الأول في الطلبات الجديدة.
          </div>
        </div>
        <PushCard always />
        <button className="btn btn-block" onClick={logout}>خروج</button>
      </div>
    </>
  );
}
