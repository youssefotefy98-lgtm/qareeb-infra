"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { clock, dayText } from "@/lib/journey";
import { CONDITION, vitalsOf } from "@/lib/report";
import { useT } from "@/components/I18n";

type Past = {
  visit_id: string; starts_at: string; service: string; nurse_name: string | null; vitals: Record<string, string | number> | null;
  medications: { name: string }[] | null; notes: string | null; condition: string | null; next_todo: string | null; supplies_low: string[] | null;
};

/** What the last nurse left for this patient; nothing shows on a first visit */
export default function PatientHistory({ visitId }: { visitId: string }) {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Past[]>([]);
  useEffect(() => {
    supabase.rpc("my_patient_history", { p_visit: visitId }).then(({ data }: { data: Past[] | null }) => setRows(data || []));
  }, [supabase, visitId]);
  if (!rows.length) return null;
  const last = rows[0];
  return (
    <div className="j-past">
      {last.next_todo && <div className="alert alert-info"><b>{t("المطلوب منك، من {x}:", { x: last.nurse_name || t("الزيارة اللي فاتت") })}</b><br />{last.next_todo}</div>}
      {last.supplies_low && last.supplies_low.length > 0 && <div className="small">{t("مستلزمات كانت قربت تخلص:")}{" "}<b>{last.supplies_low.join(t("، "))}</b></div>}
      <details className="j-more">
        <summary>{t("آخر زيارات المريض ({length})", { length: rows.length })}</summary>
        {rows.map((r) => {
          const vitals = vitalsOf(r.vitals);
          return (
            <div key={r.visit_id} className="item">
              <b>{t(r.service)}</b><div className="small muted">{dayText(r.starts_at)} {clock(r.starts_at)}{r.nurse_name ? ` · ${r.nurse_name}` : ""}</div>
              {r.condition && <div>{t("الحالة: {x}", { x: all(CONDITION)[r.condition] || r.condition })}</div>}
              {vitals.length > 0 && <div>{vitals.map((x, i) => <span key={x.key}>{i > 0 && " · "}{x.label} <b className="ltr">{x.value}</b></span>)}</div>}
              {r.medications && r.medications.length > 0 && <div>{t("الأدوية: {x}", { x: r.medications.map((m) => m.name).join(t("، ")) })}</div>}
              {r.notes && <div>{r.notes}</div>}
            </div>
          );
        })}
      </details>
    </div>
  );
}
