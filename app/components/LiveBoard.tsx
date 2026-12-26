"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "@/components/LangLink";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, waLink } from "@/lib/format";
import { VISIT_LABEL, ago, whenText } from "@/lib/admin";
import { clock, endText, shiftNow } from "@/lib/journey";
import Icon from "@/components/admin/icons";
import { useT } from "@/components/I18n";
import { tr } from "@/lib/i18n";

type Live = {
  id: string; status: string; starts_at: string; late_minutes: number | null; started_at: string | null; due_at: string | null;
  nurses: { full_name: string; phone: string } | null;
  requests: { id: string; code: number; services: { name_ar: string } | null; patients: { full_name: string; address: string; district: string | null; lat: number | null; lng: number | null; zones: { name_ar: string } | null } | null; customers: { full_name: string; phone: string } | null } | null;
  visit_events: { type: string; at: string; lat: number | null; lng: number | null; note: string | null }[];
};
const STEPS: { key: string; label: string }[] = [{ key: "confirmed", label: "مؤكدة" }, { key: "on_the_way", label: "في الطريق" }, { key: "arrived", label: "وصل" }, { key: "started", label: "شغال" }];
const REPORTS: Record<string, string> = { emergency: "الممرض ضغط طوارئ", nurse_problem: "الممرض بلّغ عن مشكلة", nurse_late: "الممرض بلّغ إنه هيتأخر" };

/** Why this visit needs a call right now, or null when it is going fine */
function riskOf(v: Live): string | null {
  const report = [...v.visit_events].filter((e) => REPORTS[e.type]).sort((a, b) => b.at.localeCompare(a.at))[0];
  const mins = Math.round((new Date(v.starts_at).getTime() - Date.now()) / 60000);
  if (report) return tr(REPORTS[report.type]) + (report.note ? `: ${report.note}` : "");
  if (["scheduled", "confirmed"].includes(v.status)) {
    if (!v.nurses) return tr("الزيارة من غير ممرض");
    if (mins <= 30) return mins >= 0 ? tr("الميعاد {starts_at} ولسه ماتحركش", { starts_at: ago(v.starts_at) }) : tr("الميعاد فات {starts_at} ولسه ماتحركش", { starts_at: ago(v.starts_at) });
  }
  if (v.status === "on_the_way" && mins < -10) return tr("الميعاد فات {starts_at} ولسه في الطريق", { starts_at: ago(v.starts_at) });
  if (v.due_at && Date.now() - new Date(v.due_at).getTime() > 30 * 60000) return tr("الشيفت خلص وقته {due_at} ولسه مفتوح", { due_at: ago(v.due_at) });
  return null;
}

export default function LiveBoard() {
  const { t: say, all } = useT();
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Live[] | null>(null);
  const [error, setError] = useState("");
  const [, tick] = useState(0);

  const load = useCallback(async () => {
    const from = new Date(Date.now() - 48 * 3600000).toISOString(), to = new Date(Date.now() + 24 * 3600000).toISOString();
    const { data, error } = await supabase.from("visits")
      .select("id, status, starts_at, late_minutes, started_at, due_at, nurses!visits_nurse_id_fkey(full_name, phone), requests(id, code, services(name_ar), patients(full_name, address, district, lat, lng, zones(name_ar)), customers(full_name, phone)), visit_events(type, at, lat, lng, note)")
      .in("status", ["scheduled", "confirmed", "on_the_way", "arrived", "started", "handed_over"])
      .gte("starts_at", from).lte("starts_at", to).order("starts_at");
    if (error) setError(errorText(error)); else { setRows((data as unknown as Live[]) || []); setError(""); }
  }, [supabase]);

  useEffect(() => {
    load();
    const ch = supabase.channel("admin-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "visits" }, () => load())
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "visit_events" }, () => load())
      .subscribe();
    const poll = setInterval(load, 60000);
    const clock = setInterval(() => tick((t) => t + 1), 30000);
    return () => { supabase.removeChannel(ch); clearInterval(poll); clearInterval(clock); };
  }, [supabase, load]);

  const everyVisit = (rows || []).map((v) => ({ v, risk: riskOf(v) }));
  const groups = [
    { title: say("محتاجة تتدخل"), list: everyVisit.filter((x) => x.risk) },
    { title: say("شغالة دلوقتي"), list: everyVisit.filter((x) => !x.risk && !["scheduled", "confirmed"].includes(x.v.status)) },
    { title: say("جاية خلال 24 ساعة"), list: everyVisit.filter((x) => !x.risk && ["scheduled", "confirmed"].includes(x.v.status)) },
  ];

  return (
    <>
      <div className="page-head"><h1>{say("التتبع المباشر")}</h1><span className="muted small">{say("بتتحدث لوحدها")}</span></div>
      {error && <div className="alert alert-danger" style={{ marginBottom: 12 }}>{error}</div>}
      {!rows && !error && <div className="card empty">{say("بيحمّل...")}</div>}
      {rows?.length === 0 && <div className="card empty">{say("مفيش زيارات شغالة أو جاية خلال 24 ساعة")}</div>}
      {groups.filter((g) => g.list.length).map((g, gi) => (
        <section key={g.title} className="a-live-group">
          <h2>{g.title} <span className="muted">{g.list.length}</span></h2>
          <div className="a-live">
            {g.list.map(({ v, risk }) => {
              const p = v.requests?.patients;
              const step = v.status === "handed_over" ? 3 : Math.max(0, all(STEPS).findIndex((s) => s.key === v.status));
              const loc = [...v.visit_events].filter((e) => e.lat).sort((a, b) => b.at.localeCompare(a.at))[0];
              return (
                <article key={v.id} className={risk ? "risk" : ""}>
                  <header><Link href={`/admin/requests?r=${v.requests?.id}`}><b>{p?.full_name}</b></Link><span>{whenText(v.starts_at)}</span></header>
                  <p className="muted">#{v.requests?.code} · {say(v.requests?.services?.name_ar)} · {say(p?.district) || say(p?.zones?.name_ar) || "—"}</p>
                  {v.started_at && (() => { const s = v.due_at ? shiftNow(v.started_at, v.due_at, 0) : null; return <p>{say("بدأ {started_at}{x}", { started_at: clock(v.started_at), x: s ? say("، وبيخلص {x}{x2}", { x: endText(v.due_at!), x2: s.over ? "" : say(" (فاضل {left})", { left: s.left }) }) : "" })}</p>; })()}
                  {risk && <p className="a-bad"><b>{risk}</b></p>}
                  <ol className="a-steps four">{all(STEPS).map((s, i) => <li key={s.key} className={i < step ? "done" : i === step ? "now" : ""}>{s.label}</li>)}</ol>
                  <footer>
                    {v.nurses ? <a className={"btn btn-sm" + (gi === 0 ? " btn-primary" : "")} href={`tel:${v.nurses.phone}`}><Icon name="phone" size={15} />{v.nurses.full_name}</a> : <Link className="btn btn-sm btn-primary" href={`/admin/requests?r=${v.requests?.id}`}>{say("حط ممرض")}</Link>}
                    <a className="btn btn-sm" href={waLink(v.requests?.customers?.phone) || "#"} target="_blank" rel="noreferrer"><Icon name="chat" size={15} />{say("العميل")}</a>
                    <a className="btn btn-sm" target="_blank" rel="noreferrer" href={p?.lat ? `https://maps.google.com/?q=${p.lat},${p.lng}` : `https://maps.google.com/?q=${encodeURIComponent(p?.address || "")}`}><Icon name="live" size={15} />{say("المريض")}</a>
                    {loc && <a className="btn btn-sm" target="_blank" rel="noreferrer" href={`https://maps.google.com/?q=${loc.lat},${loc.lng}`} title={all(VISIT_LABEL)[loc.type] || ""}><Icon name="live" size={15} />{say("مكان الممرض ({at})", { at: ago(loc.at) })}</a>}
                  </footer>
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}
