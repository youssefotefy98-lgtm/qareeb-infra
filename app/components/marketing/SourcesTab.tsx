"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { dateTime, errorText, money } from "@/lib/format";
import { todayCairo } from "@/lib/admin";
import { CHANNEL, copy, goLink, type Act, type Notify } from "@/components/marketing/shared";
import { useT } from "@/components/I18n";
import { tr } from "@/lib/i18n";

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
  if (!customers) return spend >= STOP ? [tr("وقّفه: صرف كتير من غير ولا عميل"), "chip-danger"] : [tr("لسه بدري تحكم"), ""];
  return spend / customers < GOOD ? [tr("كمّل فيه"), "chip-success"] : [tr("العميل غالي، غيّر الكلام أو وقّفه"), "chip-warning"];
}

export default function SourcesTab({ act, notify }: { act: Act; notify: Notify }) {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [days, setDays] = useState(30);
  const [d, setD] = useState<Data | null>(null);
  const [spends, setSpends] = useState<Spend[]>([]);
  const [total, setAll] = useState(false);
  const [form, setForm] = useState<"" | "link" | "spend">("");
  const load = useCallback(async () => {
    const [r, s] = await Promise.all([
      supabase.rpc("admin_marketing", { p_from: todayCairo(1 - days), p_to: todayCairo() }),
      supabase.from("marketing_spend").select("*").order("day", { ascending: false }).order("id", { ascending: false }).limit(20),
    ]);
    if (r.error || s.error) { notify(errorText(r.error || s.error), true); return; }
    setD(r.data as Data); setSpends((s.data as Spend[]) || []);
  }, [supabase, days, notify]);
  useEffect(() => { load(); }, [load]);
  if (!d) return <div className="card empty">{t("بيحمّل...")}</div>;

  const run = async (work: PromiseLike<{ error: unknown }>, done: string) => { const ok = await act(work, done); if (ok) { setForm(""); load(); } return ok; };
  const sum = (k: "customers" | "spend" | "requests") => d.channels.reduce((a, c) => a + Number(c[k]), 0);
  // the free channels bring customers too, so the cost of one counts only the channels money went to
  const paid = d.channels.filter((c) => Number(c.spend) > 0), paidCustomers = paid.reduce((a, c) => a + c.customers, 0);
  const cap = Math.floor(Number(d.budget.last_month_company) / 3), month = Number(d.budget.this_month_spend);

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="a-toolbar" style={{ marginBottom: 0 }}>
        <div className="a-seg" role="group" aria-label={t("الفترة")}>{all(PERIODS).map((p) => <button key={p.days} aria-pressed={days === p.days} onClick={() => setDays(p.days)}>{p.label}</button>)}</div>
        <div className="row" style={{ marginInlineStart: "auto" }}>
          <button className="btn btn-sm" onClick={() => setForm(form === "spend" ? "" : "spend")}>{t("سجّل صرف")}</button>
          <button className="btn btn-sm" onClick={() => setForm(form === "link" ? "" : "link")}>{t("لينك جديد")}</button>
        </div>
      </div>
      {form === "spend" && <SpendForm links={d.links} onSave={(v) => run(supabase.from("marketing_spend").insert(v), t("الصرف اتسجل."))} />}
      {form === "link" && <LinkForm onSave={(v) => run(supabase.from("marketing_links").insert(v), t("اللينك جاهز، انسخه من الجدول تحت."))} />}

      <div className="a-figures">
        <div><span>{t("عملاء جداد")}</span><b>{sum("customers")}</b><small>{t("خلصت لهم أول خدمة، من {x} طلب", { x: sum("requests") })}</small></div>
        <div><span>{t("اتصرف على التسويق")}</span><b>{money(sum("spend"))}</b><small>{t("في الفترة دي")}</small></div>
        <div><span>{t("تكلفة العميل من المدفوع")}</span><b>{paidCustomers ? money(Math.round(sum("spend") / paidCustomers)) : "—"}</b><small>{paid.length ? t("المستهدف أقل من {GOOD}", { GOOD: money(GOOD) }) : t("مفيش صرف لسه")}</small></div>
        <div><span>{t("أقصى صرف الشهر ده")}</span><b>{cap ? money(cap) : "—"}</b><small className={month > cap && cap > 0 ? "down" : ""}>{cap ? t("تلت نصيب الشركة الشهر اللي فات، اتصرف منه {month}", { month: money(month) }) : t("مفيش دخل الشهر اللي فات. أول تجربة في الخطة 5,000 ج")}</small></div>
      </div>

      <section className="a-panel">
        <div className="a-panel-head"><h2>{t("العملاء عرفونا منين")}</h2></div>
        {d.channels.length === 0 ? <div className="muted a-pad">{t("لسه مفيش طلبات في الفترة دي. أول ما ييجي طلب، مصدره هيتسجل لوحده.")}</div> : (
          <div style={{ overflowX: "auto" }}><table className="table">
            <thead><tr><th>{t("المصدر")}</th><th>{t("طلبات")}</th><th>{t("خلصت")}</th><th>{t("عملاء جداد")}</th><th>{t("نصيب الشركة")}</th><th>{t("اتصرف")}</th><th>{t("تكلفة العميل")}</th></tr></thead>
            <tbody>{d.channels.map((c) => <tr key={c.key}><td><b>{t(CHANNEL[c.key] || c.key)}</b></td><td>{c.requests}</td><td>{c.done}</td><td>{c.customers}</td><td>{money(c.company)}</td><td>{Number(c.spend) ? money(c.spend) : "—"}</td>
              <td>{Number(c.spend) && c.customers ? money(Math.round(Number(c.spend) / c.customers)) : "—"}</td></tr>)}</tbody>
          </table></div>)}
      </section>

      {d.unknown.length > 0 && <section className="a-panel">
        <div className="a-panel-head"><h2>{t("طلبات مش عارفين مصدرها")}</h2><span className="muted small">{t("اسأل العميل وإنت بتكلمه")}</span></div>
        {(total ? d.unknown : d.unknown.slice(0, 6)).map((u) => <div key={u.id} className="mk-ask">
          <div><b>#{u.code} {u.customer}</b><small>{t(u.service)} · {dateTime(u.created_at)}</small></div>
          <select className="select" aria-label={t("مصدر طلب {code}", { code: u.code })} value="" onChange={(e) => run(supabase.rpc("set_request_channel", { p_request: u.id, p_channel: e.target.value }), t("مصدر طلب #{code} اتسجل.", { code: u.code }))}>
            <option value="">{t("عرفنا منين؟")}</option>{all(PICK).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </div>)}
        {!total && d.unknown.length > 6 && <button className="a-link" onClick={() => setAll(true)}>{t("اعرض الباقي ({x})", { x: d.unknown.length - 6 })}</button>}
      </section>}

      <section className="a-panel">
        <div className="a-panel-head"><h2>{t("اللينكات")}</h2><span className="muted small">{t("حط لينك مختلف في كل مكان، والطلب بيتسجل على مكانه")}</span></div>
        <div style={{ overflowX: "auto" }}><table className="table">
          <thead><tr><th>{t("اللينك")}</th><th>{t("ضغطات")}</th><th>{t("طلبات")}</th><th>{t("عملاء جداد")}</th><th>{t("اتصرف")}</th><th>{t("الحكم")}</th><th /></tr></thead>
          <tbody>{d.links.map((l) => { const v = verdict(Number(l.spend), l.customers); return (
            <tr key={l.code} style={{ opacity: l.active ? 1 : 0.55 }}>
              <td><b>{l.label}</b><div className="small muted">{t(CHANNEL[l.channel])} · <bdi className="ltr">/go/{l.code}</bdi></div></td>
              <td>{l.clicks}</td><td>{l.requests}</td><td>{l.customers}</td><td>{Number(l.spend) ? money(l.spend) : "—"}</td>
              <td>{v ? <span className={`chip ${v[1]}`}>{v[0]}</span> : "—"}</td>
              <td><div className="row" style={{ flexWrap: "nowrap" }}><button className="btn btn-sm" onClick={() => copy(goLink(l.code), notify, t("اللينك اتنسخ."))}>{t("انسخ")}</button>
                <button className="btn btn-sm btn-ghost" onClick={() => run(supabase.from("marketing_links").update({ active: !l.active }).eq("code", l.code), l.active ? t("اللينك وقف عن العد، واللي يفتحه هيروح للصفحة الرئيسية.") : t("اللينك رجع يعد."))}>{l.active ? t("وقّفه") : t("شغّله")}</button></div></td>
            </tr>); })}</tbody>
        </table></div>
      </section>

      {spends.length > 0 && <section className="a-panel">
        <div className="a-panel-head"><h2>{t("آخر الصرف")}</h2></div>
        <div style={{ overflowX: "auto" }}><table className="table"><tbody>{spends.map((s) => <tr key={s.id}><td>{s.day}</td><td>{d.links.find((l) => l.code === s.link_code)?.label || t(CHANNEL[s.channel])}{s.note && <div className="small muted">{s.note}</div>}</td><td><b>{money(s.amount)}</b></td>
          <td><button className="btn btn-sm btn-ghost" onClick={() => { if (window.confirm(t("تمسح {amount} يوم {day}؟", { amount: money(s.amount), day: s.day }))) run(supabase.from("marketing_spend").delete().eq("id", s.id), t("اتمسح.")); }}>{t("امسح")}</button></td></tr>)}</tbody></table></div>
      </section>}
    </div>
  );
}

function SpendForm({ links, onSave }: { links: TrackedLink[]; onSave: (v: object) => Promise<boolean> }) {
  const { t, all } = useT();
  const [f, setF] = useState({ day: todayCairo(), on: "", amount: "", note: "" });
  const [busy, setBusy] = useState(false);
  return (
    <form className="card card-pad stack" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true);
      const link = links.find((l) => `link:${l.code}` === f.on);
      await onSave({ day: f.day, channel: link?.channel || f.on, link_code: link?.code || null, amount: Number(f.amount), note: f.note.trim() || null });
      setBusy(false);
    }}>
      <h2>{t("سجّل صرف")}</h2>
      <div className="grid-3">
        <div className="field"><label htmlFor="sp-on">{t("اتصرف على إيه؟")}</label><select id="sp-on" className="select" required value={f.on} onChange={(e) => setF({ ...f, on: e.target.value })}>
          <option value="">{t("اختار")}</option>
          <optgroup label={t("لينك محدد (أدق)")}>{links.map((l) => <option key={l.code} value={`link:${l.code}`}>{l.label}</option>)}</optgroup>
          <optgroup label={t("مصدر عام")}>{all(PICK).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup></select></div>
        <div className="field"><label htmlFor="sp-amount">{t("المبلغ بالجنيه")}</label><input id="sp-amount" className="input" type="number" min={1} step="any" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></div>
        <div className="field"><label htmlFor="sp-day">{t("اليوم")}</label><input id="sp-day" className="input" type="date" required max={todayCairo()} value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} /></div>
      </div>
      <div className="field"><label htmlFor="sp-note">{t("ملاحظة (اختياري)")}</label><input id="sp-note" className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
      <button className="btn btn-primary" style={{ justifySelf: "end" }} disabled={busy}>{t("احفظ الصرف")}</button>
    </form>
  );
}

function LinkForm({ onSave }: { onSave: (v: object) => Promise<boolean> }) {
  const { t, all } = useT();
  const [f, setF] = useState({ label: "", code: "", channel: "facebook", target: "/" });
  const [busy, setBusy] = useState(false);
  return (
    <form className="card card-pad stack" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await onSave({ ...f, label: f.label.trim() }); setBusy(false); }}>
      <h2>{t("لينك جديد")}</h2>
      <div className="grid-2">
        <div className="field"><label htmlFor="lk-label">{t("هتحطه فين؟")}</label><input id="lk-label" className="input" required minLength={2} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder={t("مثلاً: جروب سكان المعادي")} /></div>
        <div className="field"><label htmlFor="lk-code">{t("اسم قصير بالإنجليزي")}</label><input id="lk-code" className="input ltr" style={{ display: "block" }} required pattern="[a-z0-9][a-z0-9\-]{1,23}" title={t("حروف إنجليزي صغيرة وأرقام و -")} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toLowerCase() })} placeholder="maadi-group" /></div>
        <div className="field"><label htmlFor="lk-channel">{t("المصدر")}</label><select id="lk-channel" className="select" value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}>{all(PICK).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div className="field"><label htmlFor="lk-target">{t("بيفتح إيه؟")}</label><select id="lk-target" className="select" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })}>{all(TARGETS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      </div>
      <button className="btn btn-primary" style={{ justifySelf: "end" }} disabled={busy}>{t("اعمل اللينك")}</button>
    </form>
  );
}
