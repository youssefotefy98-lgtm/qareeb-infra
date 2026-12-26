"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { money } from "@/lib/format";
import { dayText } from "@/lib/journey";
import type { Summary } from "@/components/nurse/NurseHome";
import { BRAND } from "@/lib/site";

type Row = { visit_id: string; starts_at: string; service: string; request_code: number; amount: number; cash: number };
const date = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", day: "numeric", month: "long" });

/** This cycle's money, visit by visit, so the total is never a surprise */
export default function Earnings({ s }: { s: Summary | null }) {
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => { supabase.rpc("my_earnings").then(({ data }: { data: Row[] | null }) => setRows(data || [])); }, [supabase]);
  const [taken, setTaken] = useState<{ code: number; starts_at: string; amount: number }[]>([]);
  useEffect(() => { supabase.rpc("my_standing").then(({ data }: { data: { taken: typeof taken } | null }) => setTaken(data?.taken || [])); }, [supabase]);
  const cut = taken.reduce((t, x) => t + Number(x.amount), 0);
  const gross = Number(s?.cycle_earnings ?? 0);
  const cash = Math.max(0, rows.reduce((t, r) => t + Number(r.cash), 0));
  return (
    <div className="m-card">
      <div className="small muted">{cash + cut > gross ? (cut > 0 ? `عليك ل${BRAND.ar}` : "كاش معاك زيادة عن مستحقك") : "هتقبض عن الدورة دي"}</div>
      <div className="big">{money(Math.abs(gross - cash - cut))}</div>
      {s && <div className="small muted">الدورة من {date(s.cycle_start)} لحد {date(s.cycle_end)}، والقبض بعد ما تخلص</div>}
      {cash > 0 && <div className="small" style={{ marginTop: 6 }}>مستحقك {money(gross)}، منهم {money(cash)} كاش استلمته من العملاء</div>}
      {taken.map((x) => <div key={x.code + x.starts_at} className="small" style={{ marginTop: 6, color: "var(--danger)" }}>خصم {money(x.amount)}: رجوع في شيفت {dayText(x.starts_at)} (طلب #{x.code})</div>)}
      {rows.length === 0 ? <div className="small" style={{ marginTop: 10 }}>لسه مفيش زيارات خلصت في الدورة دي.</div> : (
        <details className="j-more" style={{ marginTop: 10 }}>
          <summary>تفاصيل الزيارات ({rows.length})</summary>
          {rows.map((r) => (
            <div key={r.visit_id} className="item row-between">
              <div><b>{r.service}</b><div className="small muted">{dayText(r.starts_at)} · طلب #{r.request_code}{Number(r.cash) > 0 ? ` · كاش معاك ${money(r.cash)}` : ""}</div></div>
              <b>{money(r.amount)}</b>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}
