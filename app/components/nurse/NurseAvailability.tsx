"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import {
  type Avail, type Slot, SLOTS, WEEKDAYS, addDays, availText, cairoToday, dayTitle, isOff,
  lastDayOfNextMonth, monthDays, monthTitle, weekCol,
} from "@/lib/availability";

type Choice = { slots: Slot[]; shift_12: boolean; shift_24: boolean };
const noChoice: Choice = { slots: [], shift_12: false, shift_24: false };

export default function NurseAvailability() {
  const supabase = supabaseBrowser();
  const today = useMemo(() => cairoToday(), []);
  const lastDay = useMemo(() => lastDayOfNextMonth(today), [today]);
  const [ty, tm] = today.split("-").map(Number);
  const months = [{ y: ty, m: tm }, tm === 12 ? { y: ty + 1, m: 1 } : { y: ty, m: tm + 1 }];

  const [monthIdx, setMonthIdx] = useState(0);
  const [map, setMap] = useState<Record<string, Avail>>({});
  const [nurseId, setNurseId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [sheet, setSheet] = useState<"day" | "weekly" | null>(null);
  const [choice, setChoice] = useState<Choice>(noChoice);
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "danger" | "success"; text: string } | null>(null);

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    const { data: n } = await supabase.from("nurses").select("id").eq("profile_id", user?.id).single();
    setNurseId(n?.id ?? null);
    const { data } = await supabase.from("availability").select("day, quick, quick_slots, shift_12, shift_24").gte("day", today).lte("day", lastDay);
    setMap(Object.fromEntries(((data as Avail[] | null) || []).map((d) => [d.day, d])));
  }, [supabase, today, lastDay]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 3500); return () => clearTimeout(t); }, [toast]);

  const { y, m } = months[monthIdx];
  const days = monthDays(y, m);
  const lead = weekCol(days[0]);
  const upcoming = Object.values(map).filter((d) => !isOff(d)).sort((a, b) => a.day.localeCompare(b.day));
  const thisMonthCount = upcoming.filter((d) => d.day.startsWith(`${y}-${String(m).padStart(2, "0")}`)).length;
  const nextWeekFilled = Array.from({ length: 7 }, (_, i) => addDays(today, i)).some((d) => !isOff(map[d]));

  function toggleDay(d: string) {
    if (d < today) return;
    setSelected((s) => (s.includes(d) ? s.filter((x) => x !== d) : [...s, d]));
  }
  function openDaySheet() {
    const first = map[selected[0]];
    setChoice(selected.length === 1 && first ? { slots: first.quick ? (first.quick_slots.length ? first.quick_slots : ["morning", "evening", "night"]) : [], shift_12: first.shift_12, shift_24: first.shift_24 } : noChoice);
    setSheet("day");
  }

  async function apply(dates: string[], c: Choice) {
    if (!nurseId || dates.length === 0) return;
    setBusy(true);
    const off = c.slots.length === 0 && !c.shift_12 && !c.shift_24;
    let error;
    if (off) {
      ({ error } = await supabase.from("availability").delete().eq("nurse_id", nurseId).in("day", dates));
    } else {
      const rows = dates.map((day) => ({ nurse_id: nurseId, day, quick: c.slots.length > 0, quick_slots: c.slots, shift_12: c.shift_12, shift_24: c.shift_24, submitted_at: new Date().toISOString() }));
      ({ error } = await supabase.from("availability").upsert(rows, { onConflict: "nurse_id,day" }));
    }
    setBusy(false);
    if (error) { setToast({ kind: "danger", text: errorText(error) }); return; }
    setToast({ kind: "success", text: off ? `اتشال ${dates.length} يوم من إتاحتك` : `اتحفظ ✓ ${dates.length} يوم` });
    setSelected([]); setSheet(null); setChoice(noChoice);
    load();
  }

  function applyWeekly() {
    const dates: string[] = [];
    for (let d = today; d <= lastDay; d = addDays(d, 1)) if (weekdays.includes(weekCol(d))) dates.push(d);
    apply(dates, choice);
  }

  const toggleSlot = (s: Slot) => setChoice((c) => ({ ...c, slots: c.slots.includes(s) ? c.slots.filter((x) => x !== s) : [...c.slots, s] }));
  const choiceEmpty = choice.slots.length === 0 && !choice.shift_12 && !choice.shift_24;

  return (
    <>
      <header className="m-head">
        <h1>إتاحتي</h1>
        <div className="sub">اختار الأيام اللي تقدر تشتغل فيها، والإدارة هترشحك للطلبات فيها</div>
        <div className="m-stats" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <div><b>{thisMonthCount}</b><span>يوم متاح في {monthTitle(y, m).split(" ")[0]}</span></div>
          <div><b>{upcoming[0] ? dayTitle(upcoming[0].day, today) : "—"}</b><span>أقرب يوم متاح</span></div>
        </div>
      </header>

      <div className="m-body">
        {!nextWeekFilled && (
          <div className="alert alert-warning small">مفيش إتاحة الأسبوع ده. لو مش مسجّل، مش هتوصلك طلبات.</div>
        )}

        <div className="m-card" style={{ padding: 12 }}>
          <div className="seg" role="tablist">
            {months.map((mo, i) => (
              <button key={i} role="tab" aria-selected={monthIdx === i} className={monthIdx === i ? "on" : ""} onClick={() => setMonthIdx(i)}>
                {i === 0 ? "الشهر ده" : "الشهر الجاي"} <span className="muted">· {monthTitle(mo.y, mo.m)}</span>
              </button>
            ))}
          </div>

          <div className="cal">
            {WEEKDAYS.map((w) => <div key={w} className="cal-wd">{w}</div>)}
            {Array.from({ length: lead }, (_, i) => <div key={"x" + i} />)}
            {days.map((d) => {
              const a = map[d];
              const past = d < today;
              const sel = selected.includes(d);
              return (
                <button key={d} type="button" disabled={past} onClick={() => toggleDay(d)}
                  className={"cal-day" + (past ? " past" : "") + (d === today ? " today" : "") + (sel ? " sel" : "") + (!isOff(a) ? " on" : "")}
                  aria-label={`${dayTitle(d)}: ${availText(a)}`} aria-pressed={sel}>
                  <span className="n">{Number(d.slice(8))}</span>
                  {!past && !isOff(a) && (
                    <span className="marks">
                      {a.quick && <i className="mk q">⚡</i>}
                      {a.shift_12 && <i className="mk s12">12</i>}
                      {a.shift_24 && <i className="mk s24">24</i>}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="legend small muted">
            <span><i className="mk q">⚡</i> سريعة</span><span><i className="mk s12">12</i> شيفت 12</span><span><i className="mk s24">24</i> شيفت 24</span>
          </div>
        </div>

        {selected.length === 0 ? (
          <div className="grid-2">
            <div className="m-card small muted" style={{ display: "grid", placeItems: "center", textAlign: "center", padding: 10 }}>اضغط على يوم أو أكتر عشان تعدّلهم</div>
            <button className="btn" style={{ minHeight: 56 }} onClick={() => { setChoice(noChoice); setWeekdays([]); setSheet("weekly"); }}>🔁 جدول أسبوعي ثابت</button>
          </div>
        ) : (
          <div className="sel-bar">
            <span><b>{selected.length}</b> يوم متحدد</span>
            <div className="row">
              <button className="btn btn-sm btn-ghost" onClick={() => setSelected([])}>إلغاء</button>
              <button className="btn btn-primary" onClick={openDaySheet}>حدد الإتاحة</button>
            </div>
          </div>
        )}

        <h2 className="m-title">جدولي الجاي</h2>
        {upcoming.length === 0 ? (
          <div className="m-card empty">لسه ماسجّلتش أي يوم</div>
        ) : (
          <div className="m-card" style={{ padding: "4px 14px" }}>
            {upcoming.slice(0, 14).map((d) => (
              <button key={d.day} type="button" className="sched-row" onClick={() => { setSelected([d.day]); setMonthIdx(d.day.slice(0, 7) === today.slice(0, 7) ? 0 : 1); }}>
                <b>{dayTitle(d.day, today)}</b>
                <span className="small">{availText(d)}</span>
              </button>
            ))}
            {upcoming.length > 14 && <div className="small muted" style={{ padding: "8px 0" }}>و{upcoming.length - 14} يوم كمان</div>}
          </div>
        )}
      </div>

      {toast && <div className={"toast alert alert-" + toast.kind}>{toast.text}</div>}

      {sheet && (
        <div className="backdrop sheet-wrap" onClick={() => setSheet(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="تحديد الإتاحة">
            <div className="sheet-grip" />
            <h2 style={{ fontSize: 17 }}>
              {sheet === "weekly" ? "جدول أسبوعي ثابت" : selected.length === 1 ? dayTitle(selected[0], today) : `${selected.length} أيام`}
            </h2>
            {sheet === "weekly" && (
              <>
                <div className="small muted">اختار أيام الأسبوع، وهيتطبق لحد آخر {monthTitle(months[1].y, months[1].m).split(" ")[0]}</div>
                <div className="wd-pick">
                  {WEEKDAYS.map((w, i) => (
                    <button key={w} type="button" aria-pressed={weekdays.includes(i)} className={weekdays.includes(i) ? "on" : ""}
                      onClick={() => setWeekdays((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i]))}>{w}</button>
                  ))}
                </div>
              </>
            )}

            <div className="opt-group">
              <div className="opt-head"><b>⚡ خدمات سريعة</b><span className="small muted">حقن، غيار، كانيولا... زيارة ساعة تقريباً</span></div>
              <div className="slot-pick">
                {SLOTS.map((s) => (
                  <button key={s.key} type="button" aria-pressed={choice.slots.includes(s.key)} className={choice.slots.includes(s.key) ? "on" : ""} onClick={() => toggleSlot(s.key)}>
                    <span className="ic">{s.icon}</span><b>{s.label}</b><span className="h">{s.hours}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="opt-group">
              <div className="opt-head"><b>🏠 شيفت مرافقة</b><span className="small muted">تفضل مع المريض طول الشيفت</span></div>
              <div className="grid-2">
                <button type="button" className={"opt-toggle" + (choice.shift_12 ? " on" : "")} aria-pressed={choice.shift_12} onClick={() => setChoice((c) => ({ ...c, shift_12: !c.shift_12 }))}>12 ساعة</button>
                <button type="button" className={"opt-toggle" + (choice.shift_24 ? " on" : "")} aria-pressed={choice.shift_24} onClick={() => setChoice((c) => ({ ...c, shift_24: !c.shift_24 }))}>24 ساعة</button>
              </div>
            </div>

            <div className="small" style={{ minHeight: 20, color: choiceEmpty ? "var(--danger)" : "var(--brand-deep)" }}>
              {choiceEmpty ? "مش متاح في الأيام دي" : "هتبقى متاح: " + availText({ day: "", quick: choice.slots.length > 0, quick_slots: choice.slots, shift_12: choice.shift_12, shift_24: choice.shift_24 })}
            </div>

            <div className="grid-2">
              {sheet === "day"
                ? <button className="btn" disabled={busy} onClick={() => apply(selected, noChoice)}>مش متاح</button>
                : <button className="btn" onClick={() => setSheet(null)}>رجوع</button>}
              <button className="btn btn-primary" disabled={busy || (sheet === "weekly" && (weekdays.length === 0 || choiceEmpty)) || (sheet === "day" && choiceEmpty)}
                onClick={() => (sheet === "weekly" ? applyWeekly() : apply(selected, choice))}>
                {busy ? "بيحفظ..." : "احفظ"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

