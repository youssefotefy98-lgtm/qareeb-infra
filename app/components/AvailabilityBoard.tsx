"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { CATEGORY_LABEL } from "@/lib/format";
import { type Avail, SLOTS, addDays, availText, cairoToday, isOff, lastDayOfNextMonth, weekCol, WEEKDAYS } from "@/lib/availability";
import { BRAND } from "@/lib/site";

type Nurse = { id: string; code: number; full_name: string; phone: string; category: string; status: string; zone_ids: number[] };
type Row = Avail & { nurse_id: string; submitted_at: string };
type Zone = { id: number; name_ar: string };
type Kind = "all" | "quick" | "shift_12" | "shift_24";

const SPAN = 14;

function waLink(phone: string, name: string) {
  const p = phone.replace(/\D/g, "").replace(/^0/, "20");
  const msg = `أهلاً ${name.split(" ")[0]} 👋\nمن فضلك سجّل الأيام اللي تقدر تشتغل فيها من تطبيق ${BRAND.ar} (تاب إتاحتي)، عشان نقدر نبعتلك طلبات.`;
  return `https://wa.me/${p}?text=${encodeURIComponent(msg)}`;
}

export default function AvailabilityBoard() {
  const supabase = supabaseBrowser();
  const today = useMemo(() => cairoToday(), []);
  const maxStart = useMemo(() => addDays(lastDayOfNextMonth(today), -(SPAN - 1)), [today]);
  const [start, setStart] = useState(today);
  const [nurses, setNurses] = useState<Nurse[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [zone, setZone] = useState(0);
  const [kind, setKind] = useState<Kind>("all");
  const [q, setQ] = useState("");
  const [seen, setSeen] = useState<Record<string, { confirmed_at: string | null; online_until: string | null }>>({});
  const [focus, setFocus] = useState<string | null>(null);

  const days = useMemo(() => Array.from({ length: SPAN }, (_, i) => addDays(start, i)), [start]);

  const load = useCallback(async () => {
    const [n, z, a] = await Promise.all([
      supabase.from("nurses").select("id, code, full_name, phone, category, status, zone_ids").in("status", ["approved", "due_payment", "onboarding"]).order("code"),
      supabase.from("zones").select("id, name_ar").eq("active", true).order("id"),
      supabase.from("availability").select("nurse_id, day, quick, quick_slots, shift_12, shift_24, submitted_at").gte("day", today).lte("day", lastDayOfNextMonth(today)),
    ]);
    const { data: pr } = await supabase.from("nurse_presence").select("nurse_id, confirmed_at, online_until");
    setSeen(Object.fromEntries(((pr as { nurse_id: string; confirmed_at: string | null; online_until: string | null }[]) || []).map((x) => [x.nurse_id, x])));
    setNurses((n.data as Nurse[]) || []);
    setZones((z.data as Zone[]) || []);
    setRows((a.data as Row[]) || []);
  }, [supabase, today]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const ch = supabase.channel("admin-avail").on("postgres_changes", { event: "*", schema: "public", table: "availability" }, () => load()).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [supabase, load]);

  const byNurse = useMemo(() => {
    const m: Record<string, Record<string, Row>> = {};
    for (const r of rows) (m[r.nurse_id] ||= {})[r.day] = r;
    return m;
  }, [rows]);

  const matches = (a?: Avail) => !isOff(a) && (kind === "all" || (kind === "quick" ? a!.quick : a![kind]));
  const list = nurses.filter((n) => (!zone || n.zone_ids.includes(zone)) && (!q || n.full_name.includes(q) || n.phone.includes(q)));
  const weekAhead = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const missing = list.filter((n) => n.status !== "onboarding" && !weekAhead.some((d) => !isOff(byNurse[n.id]?.[d])));
  // families only see a schedule the nurse confirmed in the last 7 days (settings: availability_fresh_days)
  const fresh = (id: string) => !!seen[id]?.confirmed_at && Date.now() - new Date(seen[id].confirmed_at!).getTime() < 7 * 86400000;
  const online = (id: string) => !!seen[id]?.online_until && new Date(seen[id].online_until!).getTime() > Date.now();
  const lastUpdate = (id: string) => Object.values(byNurse[id] || {}).map((r) => r.submitted_at).sort().pop();

  const dayLabel = (d: string) => ({ wd: WEEKDAYS[weekCol(d)], n: Number(d.slice(8)), m: Number(d.slice(5, 7)) });
  const focusRows = focus ? list.map((n) => ({ n, a: byNurse[n.id]?.[focus] })).filter((x) => matches(x.a)) : [];

  return (
    <>
      <div className="page-head">
        <div><h1>إتاحة الممرضين</h1><div className="muted small">مين متاح إمتى، لحد آخر الشهر الجاي. بتتحدث لوحدها لما حد يسجّل.</div></div>
      </div>

      {missing.length > 0 && (
        <div className="alert alert-warning" style={{ marginBottom: 12 }}>
          <b>{missing.length}</b> ممرض مسجّلوش أي إتاحة الأسبوع ده:{" "}
          {missing.map((n, i) => (
            <span key={n.id}>{i > 0 && "، "}<a href={waLink(n.phone, n.full_name)} target="_blank" rel="noreferrer">{n.full_name}</a></span>
          ))}
          <div className="small muted">اضغط على الاسم يفتحلك واتساب برسالة تفكير جاهزة.</div>
        </div>
      )}

      <div className="card card-pad row" style={{ marginBottom: 12, gap: 10, alignItems: "flex-end" }}>
        <div className="field" style={{ minWidth: 150 }}><label>المنطقة</label>
          <select className="select" value={zone} onChange={(e) => setZone(Number(e.target.value))}>
            <option value={0}>كل المناطق</option>
            {zones.map((z) => <option key={z.id} value={z.id}>{z.name_ar}</option>)}
          </select></div>
        <div className="field"><label>نوع الشغل</label>
          <div className="seg" style={{ gridTemplateColumns: "repeat(4, auto)", margin: 0 }}>
            {([["all", "الكل"], ["quick", "⚡ سريعة"], ["shift_12", "12 ساعة"], ["shift_24", "24 ساعة"]] as [Kind, string][]).map(([k, l]) => (
              <button key={k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>{l}</button>
            ))}
          </div></div>
        <div className="field" style={{ minWidth: 160 }}><label>بحث</label>
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="اسم أو رقم" /></div>
        <div className="row" style={{ marginInlineStart: "auto" }}>
          <button className="btn btn-sm" disabled={start <= today} onClick={() => setStart(addDays(start, -7) < today ? today : addDays(start, -7))}>→ الأسبوع اللي فات</button>
          <button className="btn btn-sm" disabled={start === today} onClick={() => setStart(today)}>النهارده</button>
          <button className="btn btn-sm" disabled={start >= maxStart} onClick={() => setStart(addDays(start, 7) > maxStart ? maxStart : addDays(start, 7))}>الأسبوع الجاي ←</button>
        </div>
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        <table className="table avail-grid">
          <thead>
            <tr>
              <th className="sticky-col">الممرض</th>
              {days.map((d) => {
                const l = dayLabel(d);
                const n = list.filter((x) => matches(byNurse[x.id]?.[d])).length;
                return (
                  <th key={d} className={"day-col" + (d === today ? " is-today" : "") + (focus === d ? " is-focus" : "") + (weekCol(d) === 6 ? " is-fri" : "")}>
                    <button onClick={() => setFocus(focus === d ? null : d)} title="اعرض مين متاح اليوم ده">
                      <span>{l.wd}</span><b>{l.n}/{l.m}</b>
                      <span className={"cnt" + (n === 0 ? " zero" : "")}>{n}</span>
                    </button>
                  </th>
                );
              })}
              <th>آخر تأكيد</th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 && <tr><td colSpan={SPAN + 2} className="empty">مفيش ممرضين</td></tr>}
            {list.map((n) => {
              const upd = lastUpdate(n.id);
              return (
                <tr key={n.id}>
                  <td className="sticky-col">
                    <b>{n.full_name}</b>
                    {online(n.id) && <div><span className="chip chip-success">متاح دلوقتي</span></div>}
                    <div className="small muted">{CATEGORY_LABEL[n.category] || n.category}{n.status === "onboarding" ? " · لسه تحت المراجعة" : ""}</div>
                  </td>
                  {days.map((d) => {
                    const a = byNurse[n.id]?.[d];
                    const show = matches(a);
                    return (
                      <td key={d} className={"av-cell" + (show ? " on" : "") + (focus === d ? " is-focus" : "")} title={availText(a)}>
                        {show && (
                          <div className="marks">
                            {a!.quick && (kind === "all" || kind === "quick") && (
                              <i className="mk q">{a!.quick_slots.length === 0 || a!.quick_slots.length === 3 ? "⚡" : SLOTS.filter((s) => a!.quick_slots.includes(s.key)).map((s) => s.short).join("")}</i>
                            )}
                            {a!.shift_12 && (kind === "all" || kind === "shift_12") && <i className="mk s12">12</i>}
                            {a!.shift_24 && (kind === "all" || kind === "shift_24") && <i className="mk s24">24</i>}
                          </div>
                        )}
                      </td>
                    );
                  })}
                  <td className="small muted" style={{ whiteSpace: "nowrap" }}>
                    {upd && !fresh(n.id) ? <a href={waLink(n.phone, n.full_name)} target="_blank" rel="noreferrer">محتاج تأكيد، مش ظاهر للعملاء</a> : upd ? new Date(seen[n.id].confirmed_at!).toLocaleDateString("ar-EG-u-nu-latn", { day: "numeric", month: "short", timeZone: "Africa/Cairo" }) : <a href={waLink(n.phone, n.full_name)} target="_blank" rel="noreferrer">ماسجّلش · فكّره</a>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="legend small muted" style={{ padding: "10px 0 12px" }}>
          <span><i className="mk q">⚡</i> سريعة طول اليوم</span>
          <span><i className="mk q">صم</i> سريعة صباحي ومسائي (ص صباحي، م مسائي، ل ليلي)</span>
          <span><i className="mk s12">12</i> شيفت 12</span><span><i className="mk s24">24</i> شيفت 24</span>
          <span>اضغط على أي يوم فوق تشوف المتاحين فيه</span>
        </div>
      </div>

      {focus && (
        <div className="card card-pad" style={{ marginTop: 12 }}>
          <div className="row-between"><h2>المتاحين {new Date(focus + "T12:00:00Z").toLocaleDateString("ar-EG-u-nu-latn", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}</h2>
            <button className="btn btn-sm btn-ghost" onClick={() => setFocus(null)}>إغلاق</button></div>
          {focusRows.length === 0 ? <div className="muted" style={{ marginTop: 8 }}>محدش متاح اليوم ده بالفلتر ده</div> : (
            <div className="stack" style={{ gap: 0, marginTop: 6 }}>
              {focusRows.map(({ n, a }) => (
                <div key={n.id} className="row-between" style={{ padding: "8px 0", borderBottom: "1px solid var(--border)" }}>
                  <div><b>{n.full_name}</b> <span className="small muted">{CATEGORY_LABEL[n.category]}</span><div className="small">{availText(a)}</div></div>
                  <a className="btn btn-sm ltr" href={`tel:${n.phone}`}>{n.phone}</a>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
