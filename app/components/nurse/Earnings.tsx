"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { money } from "@/lib/format";
import { dayText } from "@/lib/journey";
import type { Summary } from "@/components/nurse/NurseHome";
import { useT } from "@/components/I18n";
import { localeOf, pageLang } from "@/lib/i18n";

type Row = { visit_id: string; starts_at: string; service: string; request_code: number; amount: number; cash: number };
const date = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString(localeOf(pageLang()), { timeZone: "Africa/Cairo", day: "numeric", month: "long" });

/** This cycle's money, visit by visit, so the total is never a surprise */
export default function Earnings({ s }: { s: Summary | null }) {
  const { t: say } = useT();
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
      <div className="small muted">{cash + cut > gross ? (cut > 0 ? say("عليك ل{brand}") : say("كاش معاك زيادة عن مستحقك")) : say("هتقبض عن الدورة دي")}</div>
      <div className="big">{money(Math.abs(gross - cash - cut))}</div>
      {s && <div className="small muted">{say("الدورة من {cycle_start} لحد {cycle_end}، والقبض بعد ما تخلص", { cycle_start: date(s.cycle_start), cycle_end: date(s.cycle_end) })}</div>}
      {cash > 0 && <div className="small" style={{ marginTop: 6 }}>{say("مستحقك {gross}، منهم {cash} كاش استلمته من العملاء", { gross: money(gross), cash: money(cash) })}</div>}
      {taken.map((x) => <div key={x.code + x.starts_at} className="small" style={{ marginTop: 6, color: "var(--danger)" }}>{say("خصم {amount}: رجوع في شيفت {starts_at} (طلب #{code})", { amount: money(x.amount), starts_at: dayText(x.starts_at), code: x.code })}</div>)}
      {rows.length === 0 ? <div className="small" style={{ marginTop: 10 }}>{say("لسه مفيش زيارات خلصت في الدورة دي.")}</div> : (
        <details className="j-more" style={{ marginTop: 10 }}>
          <summary>{say("تفاصيل الزيارات ({length})", { length: rows.length })}</summary>
          {rows.map((r) => (
            <div key={r.visit_id} className="item row-between">
              <div><b>{say(r.service)}</b><div className="small muted">{say("{starts_at} · طلب #{request_code}{x}", { starts_at: dayText(r.starts_at), request_code: r.request_code, x: Number(r.cash) > 0 ? say(" · كاش معاك {cash}", { cash: money(r.cash) }) : "" })}</div></div>
              <b>{money(r.amount)}</b>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}
