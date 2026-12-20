"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";

type Slot = "morning" | "evening" | "night";
type Day = { day: string; quick: boolean; quick_slots: Slot[]; shift_12: boolean; shift_24: boolean };

const SLOTS: { key: Slot; label: string; hint: string }[] = [
  { key: "morning", label: "صباحي", hint: "8 – 2" },
  { key: "evening", label: "مسائي", hint: "2 – 10" },
  { key: "night", label: "ليلي", hint: "10 – 8" },
];
const DAYS_AHEAD = 14;

function cairoDate(offset: number) {
  const d = new Date(Date.now() + offset * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(d); // YYYY-MM-DD
}
function dayLabel(iso: string, i: number) {
  if (i === 0) return "النهارده";
  if (i === 1) return "بكرة";
  return new Date(iso + "T12:00:00Z").toLocaleDateString("ar-EG-u-nu-latn", { weekday: "long", day: "numeric", month: "short" });
}
const empty = (day: string): Day => ({ day, quick: false, quick_slots: [], shift_12: false, shift_24: false });
const isOff = (d: Day) => !d.quick && !d.shift_12 && !d.shift_24;

export default function NurseAvailability() {
  const supabase = supabaseBrowser();
  const [days, setDays] = useState<Day[]>([]);
  const [nurseId, setNurseId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);

  const load = useCallback(async () => {
    const dates = Array.from({ length: DAYS_AHEAD }, (_, i) => cairoDate(i));
    const { data: { user } } = await supabase.auth.getUser();
    const { data: n } = await supabase.from("nurses").select("id").eq("profile_id", user?.id).single();
    setNurseId(n?.id ?? null);
    const { data } = await supabase.from("availability").select("day, quick, quick_slots, shift_12, shift_24").gte("day", dates[0]).lte("day", dates[dates.length - 1]);
    const map = new Map((data as Day[] | null || []).map((d) => [d.day, d]));
    setDays(dates.map((d) => map.get(d) || empty(d)));
    setDirty(false);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  const update = (i: number, patch: Partial<Day>) => {
    setDays((list) => list.map((d, j) => {
      if (j !== i) return d;
      const next = { ...d, ...patch };
      if (!next.quick) next.quick_slots = [];
      if (next.quick && next.quick_slots.length === 0 && patch.quick) next.quick_slots = ["morning", "evening"];
      return next;
    }));
    setDirty(true);
  };
  const toggleSlot = (i: number, s: Slot) => {
    const d = days[i];
    const slots = d.quick_slots.includes(s) ? d.quick_slots.filter((x) => x !== s) : [...d.quick_slots, s];
    update(i, { quick_slots: slots, quick: slots.length > 0 });
  };
  const fillAll = (tpl: Partial<Day>) => { setDays((list) => list.map((d) => ({ ...d, ...tpl }))); setDirty(true); };
  const copyFirstWeek = () => { setDays((list) => list.map((d, i) => (i < 7 ? d : { ...list[i - 7], day: d.day }))); setDirty(true); };

  async function save() {
    if (!nurseId) return;
    setBusy(true); setMsg(null);
    const on = days.filter((d) => !isOff(d)).map((d) => ({ ...d, nurse_id: nurseId, submitted_at: new Date().toISOString() }));
    const off = days.filter(isOff).map((d) => d.day);
    const up = on.length ? await supabase.from("availability").upsert(on, { onConflict: "nurse_id,day" }) : { error: null };
    const del = off.length ? await supabase.from("availability").delete().eq("nurse_id", nurseId).in("day", off) : { error: null };
    setBusy(false);
    const err = up.error || del.error;
    if (err) setMsg({ kind: "danger", text: errorText(err) });
    else { setMsg({ kind: "success", text: "اتحفظ ✓ الإدارة هترشحك للطلبات في الأوقات دي." }); setDirty(false); }
  }

  return (
    <>
      <header className="m-head"><h1>إتاحتي</h1><div className="sub">قول إمتى تقدر تشتغل، عشان نرشحك للطلبات في الأوقات دي</div></header>
      <div className="m-body">
        <div className="m-card stack" style={{ gap: 8 }}>
          <b className="small">ملء سريع</b>
          <div className="grid-2">
            <button className="btn btn-sm" onClick={() => fillAll({ quick: true, quick_slots: ["morning", "evening"], shift_12: false, shift_24: false })}>خدمات سريعة كل يوم</button>
            <button className="btn btn-sm" onClick={copyFirstWeek}>كرر أول أسبوع</button>
          </div>
        </div>
        {msg && <div className={"alert alert-" + msg.kind}>{msg.text}</div>}

        {days.map((d, i) => (
          <div key={d.day} className="m-card" style={{ opacity: isOff(d) ? 0.75 : 1 }}>
            <div className="row-between">
              <b>{dayLabel(d.day, i)}</b>
              {isOff(d) ? <span className="chip">مش متاح</span> : <span className="chip chip-success">متاح</span>}
            </div>
            <div className="grid-3" style={{ marginTop: 10 }}>
              <button className={"btn btn-sm" + (d.quick ? " btn-primary" : "")} onClick={() => update(i, { quick: !d.quick })}>⚡ سريعة</button>
              <button className={"btn btn-sm" + (d.shift_12 ? " btn-primary" : "")} onClick={() => update(i, { shift_12: !d.shift_12 })}>12 ساعة</button>
              <button className={"btn btn-sm" + (d.shift_24 ? " btn-primary" : "")} onClick={() => update(i, { shift_24: !d.shift_24 })}>24 ساعة</button>
            </div>
            {d.quick && (
              <div className="grid-3" style={{ marginTop: 8 }}>
                {SLOTS.map((s) => (
                  <button key={s.key} className={"chip" + (d.quick_slots.includes(s.key) ? " chip-brand" : "")}
                    style={{ cursor: "pointer", justifyContent: "center", padding: "6px 0" }} onClick={() => toggleSlot(i, s.key)}>
                    {s.label} <span className="muted" style={{ fontWeight: 400 }}>{s.hint}</span>
                  </button>
                ))}
              </div>
            )}
            {!isOff(d) && <button className="btn btn-ghost btn-sm" style={{ marginTop: 6 }} onClick={() => update(i, { quick: false, shift_12: false, shift_24: false })}>مش متاح اليوم ده</button>}
          </div>
        ))}
        <div style={{ position: "sticky", bottom: 80 }}>
          <button className="btn btn-primary m-btn-main" disabled={!dirty || busy} onClick={save}>{busy ? "بيحفظ..." : dirty ? "احفظ الإتاحة" : "محفوظ ✓"}</button>
        </div>
      </div>
    </>
  );
}
