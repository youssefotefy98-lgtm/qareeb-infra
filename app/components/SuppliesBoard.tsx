"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "@/components/LangLink";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import { ago } from "@/lib/admin";
import { SITE_URL } from "@/lib/site";
import { SUPPLY_STATUS, type SupplyLine, type SupplyStatus } from "@/lib/supplies";
import PharmacyTerms, { type Item, type Pharmacy } from "@/components/supplies/PharmacyTerms";
import SupplyLines from "@/components/supplies/SupplyLines";
import { useQueue } from "@/components/admin/QueueContext";
import { useT } from "@/components/I18n";
import { trMessage } from "@/lib/i18n";

type Mode = "off" | "trial" | "on";
type Candidate = { pharmacy_id: string; name: string; same_district: boolean; distance_km: number | null; missing: number; list_total: number | null };
type Order = {
  id: string; code: number; status: SupplyStatus; request_id: string; request_code: number; track_token: string; created_at: string; approved_at: string | null;
  pharmacy: string | null; pharmacy_id: string | null; pharmacy_phone: string | null; patient: string; district: string | null; customer: string; customer_phone: string; nurse: string | null; items: SupplyLine[];
  list_total: number | null; discount: number | null; delivery_fee: number | null; total: number | null; qareeb_amount: number | null;
  silent_at: string | null; late_at: string | null; close_reason: string | null;
  problem: string | null; problem_at: string | null; problem_closed_at: string | null; received_at: string | null; candidates: Candidate[] | null;
};
type Data = { mode: Mode; is_owner: boolean; items: Item[]; pharmacies: Pharmacy[]; orders: Order[] };

const MODES: { key: Mode; label: string; hint: string }[] = [
  { key: "off", label: "مقفول", hint: "محدش شايف حاجة" },
  { key: "trial", label: "تجربة", hint: "بيشتغل بس على الطلبات المحجوزة برقم موبايل حد من الإدارة، وكل رسايل الواتساب بتيجي للإدارة" },
  { key: "on", label: "شغال##on", hint: "كل الممرضين والعملاء والصيدليات" },
];
const OPEN: SupplyStatus[] = ["needs_pharmacy", "waiting_family", "sent", "accepted", "on_the_way"];

export default function SuppliesBoard() {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const { reload } = useQueue();
  const [d, setD] = useState<Data | null>(null);
  const [tab, setTab] = useState<"orders" | "pharmacies">("orders");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_supplies");
    if (error) setMsg({ kind: "danger", text: errorText(error) }); else setD(data as Data);
  }, [supabase]);
  useEffect(() => { load(); const id = setInterval(load, 30000); return () => clearInterval(id); }, [load]);

  async function run(fn: () => PromiseLike<{ error: unknown }>, ok: string) {
    setBusy(true); setMsg(null);
    const { error } = await fn();
    setBusy(false);
    setMsg(error ? { kind: "danger", text: errorText(error) } : { kind: "success", text: ok });
    load(); reload();
    return !error;
  }
  const setMode = (m: (typeof MODES)[number]) => {
    if (m.key === "on" && !confirm(t("كده المستلزمات هتظهر لكل الممرضين، والرسايل هتروح للعملاء والصيدليات بجد. تمام؟"))) return;
    run(() => supabase.rpc("set_supplies_mode", { p_mode: m.key }), t("السيستم بقى: {label}", { label: m.label }));
  };

  if (!d) return <div className="empty">{msg ? msg.text : t("بيحمّل...")}</div>;
  const isOpen = (o: Order) => OPEN.includes(o.status) || (!!o.problem_at && !o.problem_closed_at);
  const open = d.orders.filter(isOpen), closed = d.orders.filter((o) => !isOpen(o));
  const delivered = d.orders.filter((o) => o.status === "delivered");
  const owed = d.pharmacies.reduce((s, p) => s + Number(p.owed), 0);

  return (
    <>
      <div className="page-head"><div><h1>{t("المستلزمات والصيدليات")}</h1>
        <div className="muted small">{t("الممرض بيكتب الناقص، الأهل يوافقوا على السعر، وأقرب صيدلية شريكة بتوصّل.")}</div></div></div>
      {msg && <div className={"alert alert-" + msg.kind} style={{ marginBottom: 12 }} role="status">{msg.text}</div>}

      <section className="card card-pad stack" style={{ marginBottom: 16, gap: 8 }}>
        <div className="row"><b>{t("حالة السيستم")}</b>
          {all(MODES).map((m) => <button key={m.key} aria-pressed={d.mode === m.key} className={"btn btn-sm" + (d.mode === m.key ? " btn-primary" : "")} disabled={busy || (!d.is_owner && d.mode !== m.key)} onClick={() => d.mode !== m.key && setMode(m)}>{m.label}</button>)}
        </div>
        <div className="small muted">{all(MODES).find((m) => m.key === d.mode)?.hint}.{!d.is_owner && t(" التغيير للمدير بس.")}</div>
      </section>

      <div className="grid-3" style={{ marginBottom: 16 }}>
        <div className="card stat"><span className="muted small">{t("طلبات مفتوحة")}</span><b>{open.length}</b></div>
        <div className="card stat"><span className="muted small">{t("اتوصّلت")}</span><b>{delivered.length}</b></div>
        <div className="card stat"><span className="muted small">{t("مستحق ل{brand} عند الصيدليات")}</span><b>{money(owed)}</b></div>
      </div>

      <div className="a-dtabs" role="tablist" style={{ marginBottom: 14 }}>
        <button role="tab" aria-selected={tab === "orders"} onClick={() => setTab("orders")}>{t("الطلبات")}</button>
        <button role="tab" aria-selected={tab === "pharmacies"} onClick={() => setTab("pharmacies")}>{t("الصيدليات والأسعار ({length})", { length: d.pharmacies.length })}</button>
      </div>

      {tab === "orders" && (
        <div className="stack">
          {d.orders.length === 0 && <div className="card empty">{t("لسه مفيش طلبات. {x}", { x: d.mode === "off" ? t("شغّل التجربة، واحجز زيارة برقم موبايلك عشان تشوف الرحلة كاملة.") : t("أول ما ممرض يكتب مستلزمات في التقرير هتظهر هنا.") })}</div>}
          {open.map((o) => <OrderCard key={o.id} o={o} busy={busy}
            onMove={(ph) => run(() => supabase.rpc("supply_set_pharmacy", { p_order: o.id, p_pharmacy: ph }), t("اتنقل، والأهل وصلهم السعر عشان يوافقوا."))}
            onCancel={() => { const why = prompt(t("سبب الإلغاء؟")); if (why !== null) run(() => supabase.rpc("supply_cancel", { p_order: o.id, p_reason: why }), t("الطلب اتلغى.")); }}
            onSolved={() => run(() => supabase.rpc("supply_close_problem", { p_order: o.id }), t("اتسجل إن المشكلة اتحلت."))} />)}
          {closed.length > 0 && (
            <div className="card" style={{ overflowX: "auto" }}>
              <table className="table">
                <thead><tr><th>{t("الطلب")}</th><th>{t("المريض")}</th><th>{t("الصيدلية")}</th><th>{t("العميل دفع")}</th><th>{t("ل{brand}")}</th><th>{t("الحالة##status")}</th></tr></thead>
                <tbody>{closed.map((o) => (
                  <tr key={o.id}><td>#{o.code}<div className="small muted">{ago(o.created_at)}</div></td><td>{o.patient}</td><td>{o.pharmacy || "—"}</td>
                    <td>{o.status === "delivered" ? money(o.total) : "—"}</td><td>{o.status === "delivered" ? money(o.qareeb_amount) : "—"}</td>
                    <td><span className={"chip " + all(SUPPLY_STATUS)[o.status].chip}>{all(SUPPLY_STATUS)[o.status].label}</span>{o.close_reason && <div className="small muted">{trMessage(o.close_reason)}</div>}</td></tr>))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {tab === "pharmacies" && <PharmacyTerms items={d.items} pharmacies={d.pharmacies} busy={busy} run={run} />}
    </>
  );
}

function OrderCard({ o, busy, onMove, onCancel, onSolved }: { o: Order; busy: boolean; onMove: (pharmacy: string) => void; onCancel: () => void; onSolved: () => void }) {
  const { t, all } = useT();
  const [pick, setPick] = useState("");
  const others = (o.candidates || []).filter((c) => c.pharmacy_id !== o.pharmacy_id);
  const problem = !!o.problem_at && !o.problem_closed_at;
  const place = (c: Candidate) => (c.same_district ? t("بتخدم المنطقة") : c.distance_km !== null ? t("{distance_km} كم", { distance_km: c.distance_km }) : t("المسافة مش معروفة"));
  return (
    <article className="card card-pad stack" style={{ gap: 10 }}>
      <div className="row-between">
        <div><b>#{o.code} · {o.patient}</b><div className="small muted">{[t(o.district), o.nurse && t("كتبها {nurse}", { nurse: o.nurse }), ago(o.created_at)].filter(Boolean).join(" · ")}</div></div>
        <span className={"chip " + (problem ? "chip-danger" : all(SUPPLY_STATUS)[o.status].chip)}>{problem ? t("فيه مشكلة") : all(SUPPLY_STATUS)[o.status].label}</span>
      </div>
      {problem && <div className="alert alert-danger">{t("الأهل كتبوا: {x}", { x: `"${o.problem}"` })}</div>}
      {o.status === "sent" && o.silent_at && <div className="alert alert-warning">{t("{pharmacy} ماردتش {approved_at}. كلّمها أو انقل الطلب.", { pharmacy: o.pharmacy, approved_at: ago(o.approved_at) })}</div>}
      {["accepted", "on_the_way"].includes(o.status) && o.late_at && <div className="alert alert-warning">{t("الطلب اتأخر عن الوقت المتفق عليه.")}</div>}
      <SupplyLines items={o.items} list={o.list_total} discount={o.discount} fee={o.delivery_fee} total={o.total} />
      {o.pharmacy && <div className="small muted">{t("{pharmacy} · نصيب {brand} {qareeb_amount}", { pharmacy: o.pharmacy, qareeb_amount: money(o.qareeb_amount) })}</div>}
      <div className="row">
        {problem && <button className="btn btn-primary btn-sm" disabled={busy} onClick={onSolved}>{t("المشكلة اتحلت")}</button>}
        {o.pharmacy_phone && <a className="btn btn-sm" href={`tel:${o.pharmacy_phone}`}>{t("كلّم الصيدلية")}</a>}
        <a className="btn btn-sm" href={`tel:${o.customer_phone}`}>{t("كلّم العميل")}</a>
        <a className="btn btn-sm" href={`${SITE_URL}/t/${o.track_token}`} target="_blank" rel="noreferrer">{t("اللي العميل شايفه")}</a>
        <Link className="btn btn-sm" href={`/admin/requests?r=${o.request_id}`}>{t("طلب #{request_code}", { request_code: o.request_code })}</Link>
        {OPEN.includes(o.status) && <button className="btn btn-danger btn-sm" disabled={busy} onClick={onCancel}>{t("إلغاء")}</button>}
      </div>
      {["needs_pharmacy", "waiting_family", "sent"].includes(o.status) && (others.length > 0 ? (
        <div className="row">
          <select className="select" aria-label={t("صيدلية تانية")} style={{ width: "auto", minWidth: 220, flex: "0 1 auto" }} value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">{t("انقله لصيدلية {x}...", { x: o.pharmacy ? t("تانية") : "" })}</option>
            {others.map((c) => <option key={c.pharmacy_id} value={c.pharmacy_id} disabled={c.missing > 0}>{c.name} · {place(c)}{c.missing > 0 ? t(" · ناقصها {missing}", { missing: c.missing }) : ` · ${money(c.list_total)}`}</option>)}
          </select>
          <button className="btn btn-sm" disabled={busy || !pick} onClick={() => { onMove(pick); setPick(""); }}>{t("انقل")}</button>
        </div>
      ) : o.status === "needs_pharmacy" && <div className="small muted">{t("مفيش صيدلية شغالة تنقله ليها. ضيف صيدلية وأسعارها الأول.")}</div>)}
    </article>
  );
}
