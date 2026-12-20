"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { timeOnly } from "@/lib/format";

type Live = {
  id: string; status: string; starts_at: string; late_minutes: number | null; not_moving_alert_at: string | null;
  nurses: { full_name: string; phone: string; gender: string | null } | null;
  requests: { code: number; services: { name_ar: string } | null; patients: { full_name: string; address: string; lat: number | null; lng: number | null; zones: { name_ar: string } | null } | null } | null;
  visit_events: { type: string; at: string; lat: number | null; lng: number | null }[];
};

const ORDER = ["confirmed", "on_the_way", "arrived", "started"];
const LABEL: Record<string, string> = { scheduled: "مؤكدة", confirmed: "مؤكدة، لسه ماتحركش", on_the_way: "في الطريق", arrived: "وصل", started: "شغال عند المريض", handed_over: "سلّم الشيفت" };

export default function LiveBoard() {
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Live[]>([]);
  const [, tick] = useState(0);

  const load = useCallback(async () => {
    const from = new Date(Date.now() - 12 * 3600000).toISOString();
    const to = new Date(Date.now() + 24 * 3600000).toISOString();
    const { data } = await supabase.from("visits")
      .select("id, status, starts_at, late_minutes, not_moving_alert_at, nurses(full_name, phone, gender), requests(code, services(name_ar), patients(full_name, address, lat, lng, zones(name_ar))), visit_events(type, at, lat, lng)")
      .in("status", ["scheduled", "confirmed", "on_the_way", "arrived", "started", "handed_over"])
      .gte("starts_at", from).lte("starts_at", to).order("starts_at");
    setRows((data as unknown as Live[]) || []);
  }, [supabase]);

  useEffect(() => {
    load();
    const ch = supabase.channel("admin-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "visits" }, () => load())
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "visit_events" }, () => load())
      .subscribe();
    const clock = setInterval(() => tick((t) => t + 1), 30000);
    return () => { supabase.removeChannel(ch); clearInterval(clock); };
  }, [supabase, load]);

  const counts = ORDER.map((k) => ({ k, n: rows.filter((r) => (r.status === "scheduled" ? "confirmed" : r.status) === k).length }));

  return (
    <>
      <div className="page-head">
        <div><h1>التتبع المباشر</h1><div className="muted small">زيارات آخر 12 ساعة والـ 24 ساعة الجاية، بتتحدث لوحدها</div></div>
      </div>
      <div className="grid-3 stats-4" style={{ gridTemplateColumns: "repeat(4, minmax(0,1fr))", marginBottom: 16 }}>
        {counts.map((c) => <div key={c.k} className="card stat"><span className="muted small">{LABEL[c.k]}</span><b>{c.n}</b></div>)}
      </div>
      {rows.length === 0 && <div className="card empty">مفيش زيارات شغالة أو قريبة دلوقتي</div>}
      <div className="stack" style={{ gap: 10 }}>
        {rows.map((v) => {
          const st = v.status === "scheduled" ? "confirmed" : v.status;
          const step = ORDER.indexOf(st);
          const p = v.requests?.patients;
          const lastLoc = [...(v.visit_events || [])].filter((e) => e.lat).sort((a, b) => b.at.localeCompare(a.at))[0];
          const minsToStart = Math.round((new Date(v.starts_at).getTime() - Date.now()) / 60000);
          const risky = st === "confirmed" && minsToStart <= 30;
          return (
            <div key={v.id} className="card card-pad" style={{ borderColor: risky || (v.late_minutes ?? 0) > 10 ? "var(--danger)" : undefined }}>
              <div className="row-between">
                <div>
                  <b>#{v.requests?.code} · {v.requests?.services?.name_ar}</b>
                  <div className="small muted">{p?.full_name} · {p?.zones?.name_ar} · الميعاد {timeOnly(v.starts_at)}</div>
                </div>
                <span className={"chip " + (risky ? "chip-danger" : st === "started" ? "chip-success" : "chip-brand")}>{LABEL[v.status] || v.status}</span>
              </div>
              <div className="steps" style={{ margin: "10px 0" }}>{ORDER.map((s, i) => <span key={s} className={i <= step ? "on" : ""} />)}</div>
              <div className="row-between small">
                <div>
                  <b>{v.nurses?.full_name}</b> · <a className="ltr" href={`tel:${v.nurses?.phone}`}>{v.nurses?.phone}</a>
                  {(v.late_minutes ?? 0) > 0 && <span style={{ color: "var(--danger)" }}> · اتأخر {v.late_minutes} دقيقة</span>}
                  {risky && <span style={{ color: "var(--danger)" }}> · فاضل {Math.max(minsToStart, 0)} دقيقة ولسه ماتحركش</span>}
                </div>
                <div className="row">
                  {lastLoc && <a className="btn btn-sm" target="_blank" rel="noreferrer" href={`https://maps.google.com/?q=${lastLoc.lat},${lastLoc.lng}`}>آخر مكان للممرض</a>}
                  <a className="btn btn-sm" target="_blank" rel="noreferrer" href={p?.lat ? `https://maps.google.com/?q=${p.lat},${p.lng}` : `https://maps.google.com/?q=${encodeURIComponent(p?.address || "")}`}>عنوان المريض</a>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
