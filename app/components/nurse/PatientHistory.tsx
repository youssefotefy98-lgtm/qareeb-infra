"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { clock, dayText } from "@/lib/journey";

type Past = {
  visit_id: string; starts_at: string; service: string; nurse_name: string | null; vitals: Record<string, string | number> | null;
  medications: { name: string }[] | null; notes: string | null; condition: string | null; next_todo: string | null; supplies_low: string[] | null;
};
const VITALS: Record<string, string> = { bp: "الضغط", pulse: "النبض", temp: "الحرارة", sugar: "السكر", spo2: "الأكسجين" };
const CONDITION: Record<string, string> = { stable: "مستقرة", needs_follow_up: "محتاجة متابعة", urgent: "عاجلة" };

/** What the last nurse left for this patient; nothing shows on a first visit */
export default function PatientHistory({ visitId }: { visitId: string }) {
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Past[]>([]);
  useEffect(() => {
    supabase.rpc("my_patient_history", { p_visit: visitId }).then(({ data }: { data: Past[] | null }) => setRows(data || []));
  }, [supabase, visitId]);
  if (!rows.length) return null;
  const last = rows[0];
  return (
    <div className="j-past">
      {last.next_todo && <div className="alert alert-info"><b>المطلوب منك، من {last.nurse_name || "الزيارة اللي فاتت"}:</b><br />{last.next_todo}</div>}
      {last.supplies_low && last.supplies_low.length > 0 && <div className="small">مستلزمات كانت قربت تخلص: <b>{last.supplies_low.join("، ")}</b></div>}
      <details className="j-more">
        <summary>آخر زيارات المريض ({rows.length})</summary>
        {rows.map((r) => {
          const vitals = Object.entries(r.vitals || {}).filter(([k, v]) => VITALS[k] && v !== "" && v !== null);
          return (
            <div key={r.visit_id} className="item">
              <b>{r.service}</b><div className="small muted">{dayText(r.starts_at)} {clock(r.starts_at)}{r.nurse_name ? ` · ${r.nurse_name}` : ""}</div>
              {r.condition && <div>الحالة: {CONDITION[r.condition] || r.condition}</div>}
              {vitals.length > 0 && <div>{vitals.map(([k, v], i) => <span key={k}>{i > 0 && " · "}{VITALS[k]} <b className="ltr">{v}</b></span>)}</div>}
              {r.medications && r.medications.length > 0 && <div>الأدوية: {r.medications.map((m) => m.name).join("، ")}</div>}
              {r.notes && <div>{r.notes}</div>}
            </div>
          );
        })}
      </details>
    </div>
  );
}
