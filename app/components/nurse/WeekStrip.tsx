"use client";

import { useEffect, useState } from "react";
import Link from "@/components/LangLink";
import { supabaseBrowser } from "@/lib/supabase/client";
import { type Avail, WEEKDAYS, addDays, cairoToday, isOff, weekCol } from "@/lib/availability";
import { useT } from "@/components/I18n";

// "إتاحتك الأسبوع ده" on the nurse home: 7 days at a glance, tap to edit.
export default function WeekStrip() {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [map, setMap] = useState<Record<string, Avail> | null>(null);
  const today = cairoToday();
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));

  useEffect(() => {
    supabase.from("availability").select("day, quick, quick_slots, shift_12, shift_24").gte("day", days[0]).lte("day", days[6])
      .then(({ data }: { data: Avail[] | null }) => setMap(Object.fromEntries((data || []).map((d) => [d.day, d]))));
  }, [supabase]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!map) return null;
  const count = days.filter((d) => !isOff(map[d])).length;
  return (
    <Link href="/nurse/availability" className="m-card week-strip" style={{ color: "inherit" }}>
      <div className="row-between">
        <b>{t("إتاحتك الأسبوع ده")}</b>
        <span className="small" style={{ color: count ? "var(--brand-deep)" : "var(--danger)" }}>{count ? t("{count} أيام · عدّل ←", { count }) : t("مسجّلتش، سجّل دلوقتي ←")}</span>
      </div>
      <div className="ws-days">
        {days.map((d) => {
          const a = map[d];
          return (
            <div key={d} className={"ws-day" + (!isOff(a) ? " on" : "")}>
              <span>{d === today ? t("النهارده") : all(WEEKDAYS)[weekCol(d)]}</span>
              <b>{Number(d.slice(8))}</b>
              <div className="marks">
                {a?.quick && <i className="mk q">⚡</i>}
                {a?.shift_12 && <i className="mk s12">12</i>}
                {a?.shift_24 && <i className="mk s24">24</i>}
              </div>
            </div>
          );
        })}
      </div>
    </Link>
  );
}
