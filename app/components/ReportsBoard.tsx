"use client";

import { useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { SOURCE_LABEL, errorText, money } from "@/lib/format";
import { todayCairo } from "@/lib/admin";
import { useT } from "@/components/I18n";
import { localeOf, pageLang } from "@/lib/i18n";

type Sums = { requests: number; cancelled: number; completed: number; revenue: number; nurses: number; partners: number; company: number };
type Report = {
  now: Sums; before: Sums; days: { day: string; requests: number; revenue: number }[];
  funnel: { requests: number; priced: number; accepted: number; confirmed: number; completed: number };
  sources: { key: string; n: number; done: number }[]; services: { key: string; n: number; revenue: number }[];
  areas: { key: string; n: number }[]; cancel_reasons: { key: string; n: number }[];
  nurses: { id: string; full_name: string; visits: number; late: number; offers: number; accepted: number; rating: number | null }[];
};
const PERIODS = [{ days: 7, label: "آخر 7 أيام" }, { days: 30, label: "آخر 30 يوم" }, { days: 90, label: "آخر 90 يوم" }];
const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : 0);
const dayText = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString(localeOf(pageLang()), { day: "numeric", month: "short", timeZone: "UTC" });

/** Where the work comes from, where it stops, and who does it */
export default function ReportsBoard() {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [days, setDays] = useState(30);
  const [r, setR] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [metric, setMetric] = useState<"revenue" | "requests">("revenue");

  useEffect(() => {
    let live = true;
    supabase.rpc("admin_reports", { p_from: todayCairo(1 - days), p_to: todayCairo() }).then(({ data, error }: { data: unknown; error: unknown }) => {
      if (!live) return;
      if (error) setError(errorText(error)); else { setR(data as Report); setError(""); }
    });
    return () => { live = false; };
  }, [supabase, days]);

  // 90 daily bars are too thin to read, so long periods are shown by week
  const bars = useMemo(() => {
    if (!r) return [];
    if (r.days.length <= 31) return r.days.map((d) => ({ label: dayText(d.day), revenue: Number(d.revenue), requests: d.requests }));
    const out: { label: string; revenue: number; requests: number }[] = [];
    for (let end = r.days.length; end > 0; end -= 7) {
      const w = r.days.slice(Math.max(0, end - 7), end);
      out.unshift({ label: t("أسبوع {day}", { day: dayText(w[0].day) }), revenue: w.reduce((a, d) => a + Number(d.revenue), 0), requests: w.reduce((a, d) => a + d.requests, 0) });
    }
    return out;
  }, [r]);

  return (
    <>
      <div className="page-head">
        <h1>{t("التقارير")}</h1>
        <div className="a-seg" role="group" aria-label={t("الفترة")}>{all(PERIODS).map((p) => <button key={p.days} aria-pressed={days === p.days} onClick={() => setDays(p.days)}>{p.label}</button>)}</div>
      </div>
      {error && <div className="alert alert-danger" style={{ marginBottom: 12 }}>{error}</div>}
      {!r && !error && <div className="card empty">{t("بيحمّل...")}</div>}
      {r && (
        <div className="stack" style={{ gap: 16 }}>
          <div className="a-figures">
            <Figure label={t("الإيراد")} value={money(r.now.revenue)} now={r.now.revenue} before={r.before.revenue} />
            <Figure label={t("صافي {brand}")} value={money(r.now.company)} now={r.now.company} before={r.before.company} />
            <Figure label={t("طلبات جديدة")} value={String(r.now.requests)} now={r.now.requests} before={r.before.requests} />
            <Figure label={t("نسبة الإلغاء")} value={`${pct(r.now.cancelled, r.now.requests)}%`} note={r.now.requests ? t("{cancelled} من {requests} طلب", { cancelled: r.now.cancelled, requests: r.now.requests }) : t("مفيش طلبات")} />
          </div>

          <section className="a-panel">
            <div className="a-panel-head"><h2>{metric === "revenue" ? t("الإيراد") : t("الطلبات الجديدة")} {bars.length && r.days.length > 31 ? t("كل أسبوع") : t("كل يوم")}</h2>
              <div className="a-seg" role="group" aria-label={t("المقياس")}><button aria-pressed={metric === "revenue"} onClick={() => setMetric("revenue")}>{t("الإيراد")}</button><button aria-pressed={metric === "requests"} onClick={() => setMetric("requests")}>{t("الطلبات")}</button></div></div>
            <Columns data={bars.map((b) => ({ label: b.label, value: b[metric] }))} format={metric === "revenue" ? money : (v) => t("{v} طلب", { v })} />
          </section>

          <div className="a-two">
            <section className="a-panel"><div className="a-panel-head"><h2>{t("الطلب بيوصل لحد فين")}</h2></div>
              <Bars rows={[[t("اتطلب"), r.funnel.requests], [t("اتحدد سعره"), r.funnel.priced], [t("ممرض وافق"), r.funnel.accepted], [t("الحركة اتأكدت"), r.funnel.confirmed], [t("الخدمة خلصت"), r.funnel.completed]]
                .map(([key, n]) => ({ key: String(key), n: Number(n), note: `${pct(Number(n), r.funnel.requests)}%` }))} max={r.funnel.requests} /></section>
            <section className="a-panel"><div className="a-panel-head"><h2>{t("العملاء بيحجزوا إزاي")}</h2></div>
              <Bars rows={r.sources.map((x) => ({ key: x.key === "bot" ? t("البوت") : all(SOURCE_LABEL)[x.key] || x.key, n: x.n, note: t("خلص منهم {done}", { done: x.done }) }))} /></section>
            <section className="a-panel"><div className="a-panel-head"><h2>{t("أكتر الخدمات طلبًا")}</h2></div>
              <Bars rows={r.services.slice(0, 8).map((x) => ({ key: x.key, n: x.n, note: money(x.revenue) }))} /></section>
            <section className="a-panel"><div className="a-panel-head"><h2>{t("أكتر المناطق طلبًا")}</h2></div>
              <Bars rows={r.areas.slice(0, 8).map((x) => ({ key: x.key, n: x.n }))} /></section>
          </div>
          {r.cancel_reasons.length > 0 && <section className="a-panel"><div className="a-panel-head"><h2>{t("ليه الطلبات بتتلغي")}</h2></div><Bars rows={r.cancel_reasons.map((x) => ({ key: x.key, n: x.n }))} /></section>}

          <section className="a-panel"><div className="a-panel-head"><h2>{t("أداء الممرضين")}</h2></div>
            <div style={{ overflowX: "auto" }}><table className="table">
              <thead><tr><th>{t("الممرض")}</th><th>{t("زيارات خلصت")}</th><th>{t("بيوافق على")}</th><th>{t("اتأخر")}</th><th>{t("التقييم")}</th></tr></thead>
              <tbody>{r.nurses.length === 0 && <tr><td colSpan={5} className="empty">{t("لسه مفيش ممرضين شغالين")}</td></tr>}
                {r.nurses.map((n) => <tr key={n.id}><td><b>{n.full_name}</b></td><td>{n.visits}</td><td>{n.offers ? t("{accepted}% من {offers} عرض", { accepted: pct(n.accepted, n.offers), offers: n.offers }) : t("ماوصلوش عروض")}</td><td className={n.late ? "a-bad" : ""}>{n.late ? t("{late} مرة", { late: n.late }) : t("لأ")}</td><td>{n.rating ?? "—"}</td></tr>)}</tbody>
            </table></div></section>
        </div>
      )}
    </>
  );
}

function Figure({ label, value, now, before, note }: { label: string; value: string; now?: number; before?: number; note?: string }) {
  const { t } = useT();
  const diff = Number(now) - Number(before);
  const text = note ?? (!Number(before) ? t("مفيش فترة قبلها للمقارنة") : diff === 0 ? t("زي الفترة اللي قبلها") : t("{x} {x2}% عن الفترة اللي قبلها", { x: diff > 0 ? t("زاد") : t("قل"), x2: Math.abs(pct(diff, Number(before))) }));
  return <div><span>{label}</span><b>{value}</b><small className={note || !Number(before) ? "" : diff > 0 ? "up" : diff < 0 ? "down" : ""}>{text}</small></div>;
}

function Bars({ rows, max }: { rows: { key: string; n: number; note?: string }[]; max?: number }) {
  const { t } = useT();
  const top = max || Math.max(1, ...rows.map((r) => r.n));
  if (!rows.length) return <div className="muted a-pad">{t("مفيش بيانات في الفترة دي.")}</div>;
  return <div className="a-bars">{rows.map((r) => <div key={r.key}><span>{t(r.key)}</span><i><u style={{ width: `${(100 * r.n) / top}%` }} /></i><b>{r.n}</b><small>{r.note}</small></div>)}</div>;
}

/** One series, so one colour and no legend. Time runs right to left like the rest of the page. */
function Columns({ data, format }: { data: { label: string; value: number }[]; format: (v: number) => string }) {
  const { t } = useT();
  const [on, setOn] = useState<number | null>(null);
  const raw = Math.max(...data.map((d) => d.value), 1);
  const unit = 10 ** Math.floor(Math.log10(raw));
  const top = Math.max([1, 2, 5, 10].map((m) => m * unit).find((v) => v >= raw)!, 2);
  const every = Math.ceil(data.length / 7);
  if (data.every((d) => d.value === 0)) return <div className="muted a-pad">{t("مفيش بيانات في الفترة دي.")}</div>;
  return (
    <>
      <div className="a-chart" onMouseLeave={() => setOn(null)}>
        <div className="a-chart-y" aria-hidden><span>{top.toLocaleString("en-US")}</span><span>{(top / 2).toLocaleString("en-US")}</span><span>0</span></div>
        <div className="a-chart-plot">
          {data.map((d, i) => (
            <button key={d.label} className={on === i ? "on" : ""} aria-label={`${d.label}: ${format(d.value)}`} onMouseEnter={() => setOn(i)} onFocus={() => setOn(i)} onClick={() => setOn(i)}>
              <i style={{ height: `${(100 * d.value) / top}%` }} />
              {i % every === 0 && <span aria-hidden className={(i / every) % 2 ? "alt" : ""}>{d.label.replace("أسبوع ", "")}</span>}
              {on === i && <em className={i < data.length / 5 ? "first" : i > data.length * 0.8 ? "last" : ""}><b>{format(d.value)}</b>{d.label}</em>}
            </button>
          ))}
        </div>
      </div>
      <details className="a-details a-pad"><summary>{t("اعرضها كجدول")}</summary><table className="table"><tbody>{data.map((d) => <tr key={d.label}><td>{d.label}</td><td>{format(d.value)}</td></tr>)}</tbody></table></details>
    </>
  );
}
