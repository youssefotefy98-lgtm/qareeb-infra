"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { durationText, errorText } from "@/lib/format";
import { ConfirmSchedule, WhyHidden, usePresence } from "@/components/nurse/PresenceCard";
import {
  AVAIL_COLUMNS, type Avail, type Part, type Slot, SLOTS, WEEKDAYS, addDays, availText, cairoToday, dayTitle, isOff,
  lastDayOfNextMonth, monthDays, monthTitle, weekCol, windowMinutes, windowText,
} from "@/lib/availability";
import { useT } from "@/components/I18n";
import { localeOf, pageLang } from "@/lib/i18n";

type Choice = { slots: Slot[]; custom: string[]; shift_12: boolean; part: Part; shift_24: boolean };
const noChoice: Choice = { slots: [], custom: [], shift_12: false, part: "any", shift_24: false };
const PARTS: { key: Part; label: string }[] = [{ key: "any", label: "أي وقت" }, { key: "day", label: "نهاري بس" }, { key: "night", label: "ليلي بس" }];
const nothing = (c: Choice) => !c.slots.length && !c.custom.length && !c.shift_12 && !c.shift_24;
const asDay = (c: Choice): Avail => ({ day: "", quick: c.slots.length + c.custom.length > 0, quick_slots: c.slots, custom: c.custom, shift_12: c.shift_12, shift_12_part: c.part, shift_24: c.shift_24 });

export default function NurseAvailability() {
  const { t: say, all } = useT();
  const supabase = supabaseBrowser();
  const { p: presence, reload: reloadPresence } = usePresence();
  const today = useMemo(() => cairoToday(), []);
  const lastDay = useMemo(() => lastDayOfNextMonth(today), [today]);
  const [ty, tm] = today.split("-").map(Number);
  const months = [{ y: ty, m: tm }, tm === 12 ? { y: ty + 1, m: 1 } : { y: ty, m: tm + 1 }];

  const [monthIdx, setMonthIdx] = useState(0);
  const [map, setMap] = useState<Record<string, Avail>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [multi, setMulti] = useState(false);
  const [visits, setVisits] = useState<Record<string, { service: string; time: string; status: string }[]>>({});
  const [sheet, setSheet] = useState<"day" | "weekly" | null>(null);
  const [choice, setChoice] = useState<Choice>(noChoice);
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "danger" | "success"; text: string } | null>(null);

  const load = useCallback(async () => {
    const [{ data }, { data: vs }] = await Promise.all([
      supabase.from("availability").select(AVAIL_COLUMNS).gte("day", today).lte("day", lastDay),
      supabase.rpc("my_visits", { p_include_recent: false }),
    ]);
    setMap(Object.fromEntries(((data as Avail[] | null) || []).map((d) => [d.day, d])));
    const byDay: Record<string, { service: string; time: string; status: string }[]> = {};
    for (const v of (vs as { starts_at: string; service: string; status: string }[] | null) || []) {
      const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date(v.starts_at));
      const time = new Date(v.starts_at).toLocaleTimeString(localeOf(pageLang()), { timeZone: "Africa/Cairo", hour: "numeric", minute: "2-digit" });
      (byDay[day] ||= []).push({ service: v.service, time, status: v.status });
    }
    setVisits(byDay);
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
    if (!multi) { openDaySheet([d]); return; }
    setSelected((s) => (s.includes(d) ? s.filter((x) => x !== d) : [...s, d]));
  }
  function openDaySheet(dates: string[] = selected) {
    setSelected(dates); setOwn(null);
    const first = map[dates[0]];
    setChoice(dates.length === 1 && first ? { slots: first.quick && !first.quick_slots.length && !first.custom.length ? ["morning", "evening", "night"] : first.quick_slots, custom: first.custom, shift_12: first.shift_12, part: first.shift_12_part, shift_24: first.shift_24 } : noChoice);
    setSheet("day");
  }

  async function apply(dates: string[], c: Choice) {
    if (dates.length === 0) return;
    setBusy(true);
    const off = nothing(c);
    const { error } = await supabase.rpc("save_my_days", { p_days: dates, p_slots: c.slots, p_custom: c.custom, p_shift_12: c.shift_12, p_shift_24: c.shift_24, p_part: c.part });
    setBusy(false);
    if (error) { setToast({ kind: "danger", text: errorText(error) }); return; }
    setToast({ kind: "success", text: off ? say("اتشال {length} يوم من إتاحتك", { length: dates.length }) : say("اتحفظ ✓ {length} يوم", { length: dates.length }) });
    setSelected([]); setMulti(false); setSheet(null); setChoice(noChoice);
    load(); reloadPresence();
  }

  // kept as a repeating schedule: the months after this one fill by themselves
  async function saveWeekly(days: number[], c: Choice) {
    setBusy(true);
    const { data, error } = await supabase.rpc("save_my_weekly", { p_days: days, p_slots: c.slots, p_shift_12: c.shift_12, p_shift_24: c.shift_24, p_custom: c.custom, p_part: c.part });
    setBusy(false);
    if (error) { setToast({ kind: "danger", text: errorText(error) }); return; }
    setToast({ kind: "success", text: data ? say("اتحفظ ✓ {data} يوم، وهيتكرر لوحده", { data }) : say("التكرار وقف. الأيام المتسجلة فضلت زي ما هي") });
    setSheet(null); setChoice(noChoice);
    load(); reloadPresence();
  }

  const toggleSlot = (s: Slot) => setChoice((c) => ({ ...c, slots: c.slots.includes(s) ? c.slots.filter((x) => x !== s) : [...c.slots, s] }));
  const choiceEmpty = nothing(choice);

  // only the services this person does: nursing for nurses, assistant services for assistants
  const services = presence?.services || [];
  const [savingService, setSavingService] = useState(0);
  const does = (k: string) => !presence || services.some((x) => x.kind === k && x.on);
  const namesOf = (k: string) => services.filter((x) => x.kind === k && x.on).map((x) => say(x.name)).join(say("، "));
  const shortest = Math.min(...services.filter((x) => x.kind === "quick" && x.on).map((x) => Number(x.hours)), 24);
  async function toggleService(id: number) {
    setSavingService(id);
    const { error } = await supabase.rpc("set_my_services", { p_off: services.filter((x) => (x.id === id ? x.on : !x.on)).map((x) => x.id) });
    if (error) setToast({ kind: "danger", text: errorText(error) });
    await reloadPresence();
    setSavingService(0);
  }

  // a time outside the three periods
  const [own, setOwn] = useState<{ from: string; to: string } | null>(null);
  const ownText = own && own.from && own.to && own.from !== own.to ? `${own.from}-${own.to}` : "";
  const tooShort = !!ownText && shortest < 24 && windowMinutes(ownText) < shortest * 60;
  function addOwn() {
    if (!ownText || tooShort) return;
    setChoice((c) => ({ ...c, custom: c.custom.includes(ownText) ? c.custom : [...c.custom, ownText].sort() }));
    setOwn(null);
  }

  return (
    <>
      <header className="m-head">
        <h1>{say("إتاحتي")}</h1>
        <div className="sub">{say("اختار الأيام اللي تقدر تشتغل فيها. العميل بيختار من المتاحين والمؤكدين بس")}</div>
        <div className="m-stats" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <div><b>{thisMonthCount}</b><span>{say("يوم متاح في {x}", { x: monthTitle(y, m).split(" ")[0] })}</span></div>
          <div><b>{upcoming[0] ? dayTitle(upcoming[0].day, today) : "—"}</b><span>{say("أقرب يوم متاح")}</span></div>
        </div>
      </header>

      <div className="m-body">
        {!nextWeekFilled && (
          <div className="alert alert-warning small">{say("مفيش إتاحة الأسبوع ده. لو مش مسجّل، مش هتوصلك طلبات ومش هتظهر للعملاء.")}</div>
        )}
        {presence && <WhyHidden p={presence} />}
        {presence && nextWeekFilled && <ConfirmSchedule p={presence} female={presence.card.gender === "female"} onDone={reloadPresence} />}

        <div className="m-card" style={{ padding: 12 }}>
          <div className="seg" role="tablist">
            {months.map((mo, i) => (
              <button key={i} role="tab" aria-selected={monthIdx === i} className={monthIdx === i ? "on" : ""} onClick={() => setMonthIdx(i)}>
                {i === 0 ? say("الشهر ده") : say("الشهر الجاي")} <span className="muted">· {monthTitle(mo.y, mo.m)}</span>
              </button>
            ))}
          </div>

          <div className="cal">
            {all(WEEKDAYS).map((w) => <div key={w} className="cal-wd">{w}</div>)}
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
                  {sel && <span className="tick" aria-hidden>✓</span>}
                  {visits[d] && <span className="vdot" title={say("عندك زيارة")} />}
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
            <span><i className="mk q">⚡</i>{" "}{say("سريعة")}</span><span><i className="mk s12">12</i>{" "}{say("شيفت 12")}</span><span><i className="mk s24">24</i>{" "}{say("شيفت 24")}</span><span><i className="vdot static" />{" "}{say("عندك زيارة")}</span>
          </div>
        </div>

        {!multi ? (
          <>
            <div className="small muted" style={{ textAlign: "center" }}>{say("اضغط على أي يوم عشان تحدد إتاحتك فيه")}</div>
            <div className="grid-2">
              <button className="btn" style={{ minHeight: 52 }} onClick={() => { setSelected([]); setMulti(true); }}>{say("☑️ اختار كذا يوم")}</button>
              <button className="btn" style={{ minHeight: 52 }} onClick={() => { setChoice(noChoice); setWeekdays([]); setSheet("weekly"); }}>{say("🔁 جدول أسبوعي ثابت")}</button>
            </div>
          </>
        ) : (
          <div className="sel-bar">
            <span>{selected.length ? <><b>{selected.length}</b>{" "}{say("يوم متحدد")}</> : say("اضغط على الأيام اللي عايزها")}</span>
            <div className="row">
              <button className="btn btn-sm btn-ghost" onClick={() => { setSelected([]); setMulti(false); }}>{say("إلغاء")}</button>
              <button className="btn btn-primary" disabled={!selected.length} onClick={() => openDaySheet()}>{say("حدد الإتاحة")}</button>
            </div>
          </div>
        )}

        {!!presence?.weekly.length && (
          <div className="m-card">
            <div className="row-between"><b>{say("🔁 جدولك الثابت")}</b><button className="btn btn-sm" disabled={busy} onClick={() => saveWeekly(presence.weekly.map((w) => w.weekday), noChoice)}>{say("وقّف التكرار")}</button></div>
            {presence.weekly.map((w) => (
              <div key={w.weekday} className="sched-row" style={{ cursor: "default" }}>
                <b>{say("كل {day}", { day: say(WEEKDAYS[w.weekday]) })}</b><span className="small">{availText({ ...w, day: "", quick: w.quick_slots.length + w.custom.length > 0 })}</span>
              </div>
            ))}
            <div className="small muted" style={{ marginTop: 6 }}>{say("الشهور الجاية بتتملي لوحدها. ولو يوم مش هينفع، اضغط عليه في التقويم وشيله.")}</div>
          </div>
        )}

        {services.length > 0 && (
          <div className="m-card stack" style={{ gap: 10 }}>
            <div><b>{say("خدماتك")}</b><div className="small muted">{say("هتوصلك طلبات الخدمات دي بس. اقفل أي خدمة مش بتعملها.")}</div></div>
            {services.map((x) => (
              <label key={x.id} className="check" style={{ gap: 10 }}>
                <input type="checkbox" checked={savingService === x.id ? !x.on : x.on} disabled={!!savingService} onChange={() => toggleService(x.id)} /><span>{say(x.name)}</span>
              </label>
            ))}
          </div>
        )}

        <h2 className="m-title">{say("جدولي الجاي")}</h2>
        {Object.keys(visits).length > 0 && (
          <div className="m-card" style={{ padding: "4px 14px" }}>
            <div className="small muted" style={{ paddingTop: 8 }}>{say("زيارات متأكدة ليك")}</div>
            {Object.entries(visits).sort(([a], [b]) => a.localeCompare(b)).flatMap(([day, list]) => list.map((v, i) => (
              <div key={day + i} className="sched-row" style={{ cursor: "default" }}>
                <b>🩺 {dayTitle(day, today)} · {v.time}</b>
                <span className="small">{say(v.service)}</span>
              </div>
            )))}
          </div>
        )}
        {upcoming.length === 0 ? (
          <div className="m-card empty">{say("لسه ماسجّلتش أي يوم")}</div>
        ) : (
          <div className="m-card" style={{ padding: "4px 14px" }}>
            {upcoming.slice(0, 14).map((d) => (
              <button key={d.day} type="button" className="sched-row" onClick={() => { setMonthIdx(d.day.slice(0, 7) === today.slice(0, 7) ? 0 : 1); openDaySheet([d.day]); }}>
                <b>{dayTitle(d.day, today)}</b>
                <span className="small">{availText(d)}</span>
              </button>
            ))}
            {upcoming.length > 14 && <div className="small muted" style={{ padding: "8px 0" }}>{say("و{x} يوم كمان", { x: upcoming.length - 14 })}</div>}
          </div>
        )}
      </div>

      {toast && <div className={"toast alert alert-" + toast.kind}>{toast.text}</div>}

      {sheet && (
        <div className="backdrop sheet-wrap" onClick={() => { setSheet(null); setOwn(null); if (!multi) setSelected([]); }}>
          <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={say("تحديد الإتاحة")}>
            <div className="sheet-grip" />
            <div className="row-between">
              <h2 style={{ fontSize: 17 }}>
                {sheet === "weekly" ? say("جدول أسبوعي ثابت") : selected.length === 1 ? dayTitle(selected[0], today) : say("{length} أيام", { length: selected.length })}
              </h2>
              <button className="btn btn-sm btn-ghost" onClick={() => { setSheet(null); setOwn(null); if (!multi) setSelected([]); }}>{say("إغلاق")}</button>
            </div>
            {sheet === "day" && selected.length === 1 && map[selected[0]] && !isOff(map[selected[0]]) && (
              <div className="alert alert-success small" style={{ margin: 0 }}>{say("دلوقتي: {x}", { x: availText(map[selected[0]]) })}</div>
            )}
            {sheet === "day" && selected.length === 1 && visits[selected[0]] && (
              <div className="alert alert-info small" style={{ margin: 0 }}>{say("🩺 عندك {x}", { x: visits[selected[0]].map((v) => say("{service} الساعة {time}", { service: say(v.service), time: v.time })).join(say("، ")) })}</div>
            )}
            {sheet === "weekly" && (
              <>
                <div className="small muted">{say("اختار أيام الأسبوع مرة واحدة، والجدول هيتكرر كل أسبوع لوحده")}</div>
                <div className="wd-pick">
                  {all(WEEKDAYS).map((w, i) => (
                    <button key={w} type="button" aria-pressed={weekdays.includes(i)} className={weekdays.includes(i) ? "on" : ""}
                      onClick={() => setWeekdays((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i]))}>{w}</button>
                  ))}
                </div>
              </>
            )}

            {does("quick") && <div className="opt-group">
              <div className="opt-head"><b>{say("⚡ زيارات")}</b><span className="small muted">{namesOf("quick")}</span></div>
              <div className="slot-pick">
                {all(SLOTS).map((s) => (
                  <button key={s.key} type="button" aria-pressed={choice.slots.includes(s.key)} className={choice.slots.includes(s.key) ? "on" : ""} onClick={() => toggleSlot(s.key)}>
                    <span className="ic">{s.icon}</span><b>{s.label}</b><span className="h">{s.hours}</span>
                  </button>
                ))}
              </div>
              {choice.custom.map((w) => (
                <div key={w} className="row-between own-time"><b>🕐 {windowText(w)}</b>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setChoice((c) => ({ ...c, custom: c.custom.filter((x) => x !== w) }))}>{say("شيله")}</button></div>
              ))}
              {own ? (
                <div className="stack" style={{ gap: 8 }}>
                  <div className="grid-2">
                    <div className="field"><label htmlFor="own-from">{say("من الساعة")}</label><input id="own-from" className="input" type="time" value={own.from} onChange={(e) => setOwn({ ...own, from: e.target.value })} /></div>
                    <div className="field"><label htmlFor="own-to">{say("لحد الساعة")}</label><input id="own-to" className="input" type="time" value={own.to} onChange={(e) => setOwn({ ...own, to: e.target.value })} /></div>
                  </div>
                  {tooShort ? <div className="small" role="alert" style={{ color: "var(--danger)" }}>{say("أقصر خدمة عندك مدتها {time}. خلي الوقت قدها أو أكتر.", { time: durationText(shortest * 60) })}</div>
                    : ownText && own.to < own.from ? <div className="small muted">{say("هيخلص تاني يوم الصبح.")}</div> : null}
                  <div className="grid-2">
                    <button type="button" className="btn btn-sm" onClick={() => setOwn(null)}>{say("إلغاء")}</button>
                    <button type="button" className="btn btn-sm btn-primary" disabled={!ownText || tooShort} onClick={addOwn}>{say("ضيف الوقت")}</button>
                  </div>
                </div>
              ) : choice.custom.length < 4 && <button type="button" className="btn btn-sm" onClick={() => setOwn({ from: "", to: "" })}>{say("+ وقت معين")}</button>}
            </div>}

            {(does("shift_12") || does("shift_24")) && <div className="opt-group">
              <div className="opt-head"><b>{say("🏠 شيفت مرافقة")}</b><span className="small muted">{say("تفضل مع المريض طول الشيفت")}</span></div>
              <div className={does("shift_12") && does("shift_24") ? "grid-2" : "stack"}>
                {does("shift_12") && <button type="button" className={"opt-toggle" + (choice.shift_12 ? " on" : "")} aria-pressed={choice.shift_12} onClick={() => setChoice((c) => ({ ...c, shift_12: !c.shift_12, part: "any" }))}>{say("12 ساعة")}</button>}
                {does("shift_24") && <button type="button" className={"opt-toggle" + (choice.shift_24 ? " on" : "")} aria-pressed={choice.shift_24} onClick={() => setChoice((c) => ({ ...c, shift_24: !c.shift_24 }))}>{say("24 ساعة")}</button>}
              </div>
              {choice.shift_12 && (
                <div className="seg" role="group" aria-label={say("وقت شيفت 12 ساعة")} style={{ gridTemplateColumns: "repeat(3, 1fr)", margin: 0 }}>
                  {all(PARTS).map((x) => <button key={x.key} type="button" aria-pressed={choice.part === x.key} className={choice.part === x.key ? "on" : ""} onClick={() => setChoice((c) => ({ ...c, part: x.key }))}>{x.label}</button>)}
                </div>
              )}
            </div>}

            <div className="small" style={{ minHeight: 20, color: choiceEmpty ? "var(--danger)" : "var(--brand-deep)" }}>
              {choiceEmpty ? say("مش متاح في الأيام دي") : say("هتبقى متاح: ") + availText(asDay(choice))}
            </div>

            <div className="grid-2">
              {sheet === "day"
                ? <button className="btn" disabled={busy} onClick={() => apply(selected, noChoice)}>{say("مش متاح")}</button>
                : <button className="btn" onClick={() => setSheet(null)}>{say("رجوع")}</button>}
              <button className="btn btn-primary" disabled={busy || !!own || (sheet === "weekly" && (weekdays.length === 0 || choiceEmpty)) || (sheet === "day" && choiceEmpty)}
                onClick={() => (sheet === "weekly" ? saveWeekly(weekdays, choice) : apply(selected, choice))}>
                {busy ? say("بيحفظ...") : say("احفظ")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

