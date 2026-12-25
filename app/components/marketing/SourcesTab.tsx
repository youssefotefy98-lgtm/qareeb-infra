"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { dateTime, errorText, money } from "@/lib/format";
import { todayCairo } from "@/lib/admin";
import { CHANNEL, copy, goLink, type Act, type Say } from "@/components/marketing/shared";

type Channel = { key: string; requests: number; done: number; customers: number; company: number; spend: number };
type TrackedLink = { code: string; label: string; channel: string; target: string; active: boolean; clicks: number; requests: number; customers: number; spend: number };
type Unknown = { id: string; code: number; created_at: string; customer: string; service: string };
type Data = { channels: Channel[]; links: TrackedLink[]; unknown: Unknown[]; budget: { last_month_company: number; this_month_spend: number } };
type Spend = { id: number; day: string; channel: string; link_code: string | null; amount: number; note: string | null };

const PERIODS = [{ days: 30, label: "آخر 30 يوم" }, { days: 90, label: "آخر 90 يوم" }, { days: 365, label: "آخر سنة" }];
/** The rules from the marketing plan: keep an ad under 300 per customer, stop it at 1,000 with none, ads up to a third of last month's company share */
const GOOD = 300, STOP = 1000;
const TARGETS = [["/", "الصفحة الرئيسية"], ["whatsapp", "محادثة واتساب"], ["/book", "صفحة الحجز"], ["/after-hospital", "بعد المستشفى"], ["/abroad", "أهلك في مصر"], ["/packages", "الباقات"]];
const PICK = Object.entries(CHANNEL).filter(([k]) => k !== "unknown");

function verdict(spend: number, customers: number): [string, string] | null {
  if (!spend) return null;
  if (!customers) return spend >= STOP ? ["وقّفه: صرف كتير من غير ولا عميل", "chip-danger"] : ["لسه بدري تحكم", ""];
  return spend / customers < GOOD ? ["كمّل فيه", "chip-success"] : ["العميل غالي، غيّر الكلام أو وقّفه", "chip-warning"];
}

export default function SourcesTab({ act, say }: { act: Act; say: Say }) {
  const supabase = supabaseBrowser();
  const [days, setDays] = useState(30);
  const [d, setD] = useState<Data | null>(null);
  const [spends, setSpends] = useState<Spend[]>([]);
  const [all, setAll] = useState(false);
  const [form, setForm] = useState<"" | "link" | "spend">("");
  const load = useCallback(async () => {
    const [r, s] = await Promise.all([
      supabase.rpc("admin_marketing", { p_from: todayCairo(1 - days), p_to: todayCairo() }),
      supabase.from("marketing_spend").select("*").order("day", { ascending: false }).order("id", { ascending: false }).limit(20),
    ]);
    if (r.error || s.error) { say(errorText(r.error || s.error), true); return; }
    setD(r.data as Data); setSpends((s.data as Spend[]) || []);
  }, [supabase, days, say]);
  useEffect(() => { load(); }, [load]);
  if (!d) return <div className="card empty">بيحمّل...</div>;

  const run = async (work: PromiseLike<{ error: unknown }>, done: string) => { const ok = await act(work, done); if (ok) { setForm(""); load(); } return ok; };
  const sum = (k: "customers" | "spend" | "requests") => d.channels.reduce((a, c) => a + Number(c[k]), 0);
  // the free channels bring customers too, so the cost of one counts only the channels money went to
  const paid = d.channels.filter((c) => Number(c.spend) > 0), paidCustomers = paid.reduce((a, c) => a + c.customers, 0);
  const cap = Math.floor(Number(d.budget.last_month_company) / 3), month = Number(d.budget.this_month_spend);

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="a-toolbar" style={{ marginBottom: 0 }}>
        <div className="a-seg" role="group" aria-label="الفترة">{PERIODS.map((p) => <button key={p.days} aria-pressed={days === p.days} onClick={() => setDays(p.days)}>{p.label}</button>)}</div>
        <div className="row" style={{ marginInlineStart: "auto" }}>
          <button className="btn btn-sm" onClick={() => setForm(form === "spend" ? "" : "spend")}>سجّل صرف</button>
          <button className="btn btn-sm" onClick={() => setForm(form === "link" ? "" : "link")}>لينك جديد</button>
        </div>
      </div>
      {form === "spend" && <SpendForm links={d.links} onSave={(v) => run(supabase.from("marketing_spend").insert(v), "الصرف اتسجل.")} />}
      {form === "link" && <LinkForm onSave={(v) => run(supabase.from("marketing_links").insert(v), "اللينك جاهز، انسخه من الجدول تحت.")} />}

      <div className="a-figures">
        <div><span>عملاء جداد</span><b>{sum("customers")}</b><small>خلصت لهم أول خدمة، من {sum("requests")} طلب</small></div>
        <div><span>اتصرف على التسويق</span><b>{money(sum("spend"))}</b><small>في الفترة دي</small></div>
        <div><span>تكلفة العميل من المدفوع</span><b>{paidCustomers ? money(Math.round(sum("spend") / paidCustomers)) : "—"}</b><small>{paid.length ? `المستهدف أقل من ${money(GOOD)}` : "مفيش صرف لسه"}</small></div>
        <div><span>أقصى صرف الشهر ده</span><b>{cap ? money(cap) : "—"}</b><small className={month > cap && cap > 0 ? "down" : ""}>{cap ? `تلت نصيب الشركة الشهر اللي فات، اتصرف منه ${money(month)}` : "مفيش دخل الشهر اللي فات. أول تجربة في الخطة 5,000 ج"}</small></div>
      </div>

      <section className="a-panel">
        <div className="a-panel-head"><h2>العملاء عرفونا منين</h2></div>
        {d.channels.length === 0 ? <div className="muted a-pad">لسه مفيش طلبات في الفترة دي. أول ما ييجي طلب، مصدره هيتسجل لوحده.</div> : (
          <div style={{ overflowX: "auto" }}><table className="table">
            <thead><tr><th>المصدر</th><th>طلبات</th><th>خلصت</th><th>عملاء جداد</th><th>نصيب الشركة</th><th>اتصرف</th><th>تكلفة العميل</th></tr></thead>
            <tbody>{d.channels.map((c) => <tr key={c.key}><td><b>{CHANNEL[c.key] || c.key}</b></td><td>{c.requests}</td><td>{c.done}</td><td>{c.customers}</td><td>{money(c.company)}</td><td>{Number(c.spend) ? money(c.spend) : "—"}</td>
              <td>{Number(c.spend) && c.customers ? money(Math.round(Number(c.spend) / c.customers)) : "—"}</td></tr>)}</tbody>
          </table></div>)}
      </section>

      {d.unknown.length > 0 && <section className="a-panel">
        <div className="a-panel-head"><h2>طلبات مش عارفين مصدرها</h2><span className="muted small">اسأل العميل وإنت بتكلمه</span></div>
        {(all ? d.unknown : d.unknown.slice(0, 6)).map((u) => <div key={u.id} className="mk-ask">
          <div><b>#{u.code} {u.customer}</b><small>{u.service} · {dateTime(u.created_at)}</small></div>
          <select className="select" aria-label={`مصدر طلب ${u.code}`} value="" onChange={(e) => run(supabase.rpc("set_request_channel", { p_request: u.id, p_channel: e.target.value }), `مصدر طلب #${u.code} اتسجل.`)}>
            <option value="">عرفنا منين؟</option>{PICK.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </div>)}
        {!all && d.unknown.length > 6 && <button className="a-link" onClick={() => setAll(true)}>اعرض الباقي ({d.unknown.length - 6})</button>}
      </section>}

      <section className="a-panel">
        <div className="a-panel-head"><h2>اللينكات</h2><span className="muted small">حط لينك مختلف في كل مكان، والطلب بيتسجل على مكانه</span></div>
        <div style={{ overflowX: "auto" }}><table className="table">
          <thead><tr><th>اللينك</th><th>ضغطات</th><th>طلبات</th><th>عملاء جداد</th><th>اتصرف</th><th>الحكم</th><th /></tr></thead>
          <tbody>{d.links.map((l) => { const v = verdict(Number(l.spend), l.customers); return (
            <tr key={l.code} style={{ opacity: l.active ? 1 : 0.55 }}>
              <td><b>{l.label}</b><div className="small muted">{CHANNEL[l.channel]} · <bdi className="ltr">/go/{l.code}</bdi></div></td>
              <td>{l.clicks}</td><td>{l.requests}</td><td>{l.customers}</td><td>{Number(l.spend) ? money(l.spend) : "—"}</td>
              <td>{v ? <span className={`chip ${v[1]}`}>{v[0]}</span> : "—"}</td>
              <td><div className="row" style={{ flexWrap: "nowrap" }}><button className="btn btn-sm" onClick={() => copy(goLink(l.code), say, "اللينك اتنسخ.")}>انسخ</button>
                <button className="btn btn-sm btn-ghost" onClick={() => run(supabase.from("marketing_links").update({ active: !l.active }).eq("code", l.code), l.active ? "اللينك وقف عن العد، واللي يفتحه هيروح للصفحة الرئيسية." : "اللينك رجع يعد.")}>{l.active ? "وقّفه" : "شغّله"}</button></div></td>
            </tr>); })}</tbody>
        </table></div>
      </section>

      {spends.length > 0 && <section className="a-panel">
        <div className="a-panel-head"><h2>آخر الصرف</h2></div>
        <div style={{ overflowX: "auto" }}><table className="table"><tbody>{spends.map((s) => <tr key={s.id}><td>{s.day}</td><td>{d.links.find((l) => l.code === s.link_code)?.label || CHANNEL[s.channel]}{s.note && <div className="small muted">{s.note}</div>}</td><td><b>{money(s.amount)}</b></td>
          <td><button className="btn btn-sm btn-ghost" onClick={() => { if (window.confirm(`تمسح ${money(s.amount)} يوم ${s.day}؟`)) run(supabase.from("marketing_spend").delete().eq("id", s.id), "اتمسح."); }}>امسح</button></td></tr>)}</tbody></table></div>
      </section>}
    </div>
  );
}

function SpendForm({ links, onSave }: { links: TrackedLink[]; onSave: (v: object) => Promise<boolean> }) {
  const [f, setF] = useState({ day: todayCairo(), on: "", amount: "", note: "" });
  const [busy, setBusy] = useState(false);
  return (
    <form className="card card-pad stack" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true);
      const link = links.find((l) => `link:${l.code}` === f.on);
      await onSave({ day: f.day, channel: link?.channel || f.on, link_code: link?.code || null, amount: Number(f.amount), note: f.note.trim() || null });
      setBusy(false);
    }}>
      <h2>سجّل صرف</h2>
      <div className="grid-3">
        <div className="field"><label htmlFor="sp-on">اتصرف على إيه؟</label><select id="sp-on" className="select" required value={f.on} onChange={(e) => setF({ ...f, on: e.target.value })}>
          <option value="">اختار</option>
          <optgroup label="لينك محدد (أدق)">{links.map((l) => <option key={l.code} value={`link:${l.code}`}>{l.label}</option>)}</optgroup>
          <optgroup label="مصدر عام">{PICK.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup></select></div>
        <div className="field"><label htmlFor="sp-amount">المبلغ بالجنيه</label><input id="sp-amount" className="input" type="number" min={1} step="any" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></div>
        <div className="field"><label htmlFor="sp-day">اليوم</label><input id="sp-day" className="input" type="date" required max={todayCairo()} value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} /></div>
      </div>
      <div className="field"><label htmlFor="sp-note">ملاحظة (اختياري)</label><input id="sp-note" className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
      <button className="btn btn-primary" style={{ justifySelf: "end" }} disabled={busy}>احفظ الصرف</button>
    </form>
  );
}

function LinkForm({ onSave }: { onSave: (v: object) => Promise<boolean> }) {
  const [f, setF] = useState({ label: "", code: "", channel: "facebook", target: "/" });
  const [busy, setBusy] = useState(false);
  return (
    <form className="card card-pad stack" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await onSave({ ...f, label: f.label.trim() }); setBusy(false); }}>
      <h2>لينك جديد</h2>
      <div className="grid-2">
        <div className="field"><label htmlFor="lk-label">هتحطه فين؟</label><input id="lk-label" className="input" required minLength={2} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="مثلاً: جروب سكان المعادي" /></div>
        <div className="field"><label htmlFor="lk-code">اسم قصير بالإنجليزي</label><input id="lk-code" className="input ltr" style={{ display: "block" }} required pattern="[a-z0-9][a-z0-9\-]{1,23}" title="حروف إنجليزي صغيرة وأرقام و -" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toLowerCase() })} placeholder="maadi-group" /></div>
        <div className="field"><label htmlFor="lk-channel">المصدر</label><select id="lk-channel" className="select" value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}>{PICK.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div className="field"><label htmlFor="lk-target">بيفتح إيه؟</label><select id="lk-target" className="select" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })}>{TARGETS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      </div>
      <button className="btn btn-primary" style={{ justifySelf: "end" }} disabled={busy}>اعمل اللينك</button>
    </form>
  );
}
