"use client";

import { useState } from "react";
import { bpOf, numberOf, type Vitals } from "@/lib/report";
import { useT } from "@/components/I18n";
import { localeOf, pageLang } from "@/lib/i18n";

export type Reading = { at: string; vitals: Vitals | null };
type Series = { name: string; color: string; pick: (v: Vitals | null) => number | null };
type Chart = { key: string; title: string; note?: string; series: Series[]; text: (v: Vitals | null) => string };

const CHARTS: Chart[] = [
  { key: "bp", title: "الضغط", series: [
      { name: "الرقم الكبير", color: "var(--chart-1)", pick: (v) => bpOf(v)?.[0] ?? null },
      { name: "الرقم الصغير", color: "var(--chart-2)", pick: (v) => bpOf(v)?.[1] ?? null },
    ], text: (v) => bpOf(v)?.join("/") ?? "" },
  { key: "sugar", title: "السكر", note: "السكر بيفرق قبل الأكل وبعده، فماتقارنش قراءتين من غير ما تعرف اتقاسوا إمتى.",
    series: [{ name: "السكر", color: "var(--chart-1)", pick: (v) => numberOf(v?.sugar) }], text: (v) => String(numberOf(v?.sugar) ?? "") },
];
const W = 340, H = 150, L = 34, R = 40, T = 12, B = 24;
// the marks around it keep "19 ديسمبر" in Arabic order inside the left-to-right drawing
const day = (at: string) => (pageLang() === "en" ? "\u2066" : "\u2067") + new Date(at).toLocaleDateString(localeOf(pageLang()), { timeZone: "Africa/Cairo", day: "numeric", month: "short" }) + "\u2069";
const full = (at: string) => new Date(at).toLocaleString(localeOf(pageLang()), { timeZone: "Africa/Cairo", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Blood pressure and sugar over time. A chart needs two readings; before that the report itself says it all. */
export default function VitalsChart({ readings, title, sub }: { readings: Reading[]; title: string; sub?: string }) {
  const { all } = useT();
  const charts = all(CHARTS).map((c) => ({ c, rows: readings.filter((r) => c.series.every((s) => s.pick(r.vitals) !== null)).sort((a, b) => a.at.localeCompare(b.at)) }))
    .filter((x) => x.rows.length >= 2);
  if (!charts.length) return null;
  return (
    <section className="m-card vc" aria-label={title}>
      <b className="vc-title">{title}</b>
      {sub && <div className="small muted">{sub}</div>}
      {charts.map(({ c, rows }) => <One key={c.key} c={c} rows={rows} />)}
    </section>
  );
}

function One({ c, rows }: { c: Chart; rows: Reading[] }) {
  const { t } = useT();
  const [at, setAt] = useState<number | null>(null);
  const cur = Math.min(at ?? rows.length - 1, rows.length - 1);
  const values = rows.flatMap((r) => c.series.map((s) => s.pick(r.vitals)!));
  const step = Math.max(...values) - Math.min(...values) > 120 ? 100 : Math.max(...values) - Math.min(...values) > 50 ? 40 : 20;
  const lo = Math.floor((Math.min(...values) - 5) / step) * step, hi = Math.ceil((Math.max(...values) + 5) / step) * step;
  const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
  const t0 = new Date(rows[0].at).getTime(), span = new Date(rows[rows.length - 1].at).getTime() - t0;
  const x = (i: number) => (span ? L + ((new Date(rows[i].at).getTime() - t0) / span) * (W - L - R) : L + (i / (rows.length - 1)) * (W - L - R));
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);

  function point(e: React.PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect(), px = ((e.clientX - box.left) / box.width) * W;
    setAt(rows.reduce((best, _, i) => (Math.abs(x(i) - px) < Math.abs(x(best) - px) ? i : best), 0));
  }
  return (
    <div className="vc-one">
      <div className="row-between"><b>{t(c.title)}</b><span className="small muted">{full(rows[cur].at)}: <b className="vc-now"><bdi dir="ltr">{c.text(rows[cur].vitals)}</bdi></b></span></div>
      <svg viewBox={`0 0 ${W} ${H}`} direction="ltr" role="img" tabIndex={0} onPointerMove={point} onPointerDown={point} onPointerLeave={() => setAt(null)}
        aria-label={t("{title}: {length} قراءات، أول قراءة {vitals} وآخر قراءة {vitals2}. كل القراءات في الجدول تحت الرسم.", { title: t(c.title), length: rows.length, vitals: c.text(rows[0].vitals), vitals2: c.text(rows[rows.length - 1].vitals) })}
        onKeyDown={(e) => { if (e.key === "ArrowLeft") setAt(Math.max(0, cur - 1)); if (e.key === "ArrowRight") setAt(Math.min(rows.length - 1, cur + 1)); }}>
        {ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="vc-grid" /><text x={L - 6} y={y(v) + 3.5} textAnchor="end">{v}</text></g>)}
        <text x={L} y={H - 6} textAnchor="start">{day(rows[0].at)}</text>
        {day(rows[0].at) !== day(rows[rows.length - 1].at) && <text x={W - R} y={H - 6} textAnchor="end">{day(rows[rows.length - 1].at)}</text>}
        {at !== null && <line x1={x(cur)} x2={x(cur)} y1={T} y2={H - B} className="vc-cross" />}
        {c.series.map((s) => (
          <g key={s.name}>
            <polyline points={rows.map((r, i) => `${x(i)},${y(s.pick(r.vitals)!)}`).join(" ")} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {rows.map((r, i) => (rows.length <= 14 || i === cur) && <circle key={r.at + i} cx={x(i)} cy={y(s.pick(r.vitals)!)} r={i === cur ? 5 : 4} fill={s.color} className="vc-dot" />)}
            <text x={W - R + 9} y={y(s.pick(rows[rows.length - 1].vitals)!) + 4} className="vc-end">{s.pick(rows[rows.length - 1].vitals)}</text>
          </g>
        ))}
      </svg>
      {c.series.length > 1 && <div className="vc-legend">{c.series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{t(s.name)}</span>)}</div>}
      {c.note && <div className="small muted">{t(c.note)}</div>}
      <details className="small"><summary>{t("كل قراءات {title} ({length})", { title: t(c.title), length: rows.length })}</summary>
        <table className="vc-table"><tbody>{[...rows].reverse().map((r, i) => <tr key={r.at + i}><td>{full(r.at)}</td><td><bdi dir="ltr">{c.text(r.vitals)}</bdi></td></tr>)}</tbody></table>
      </details>
    </div>
  );
}
