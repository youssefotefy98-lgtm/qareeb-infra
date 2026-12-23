"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import {
  CATEGORY_LABEL, OFFER_LABEL, SOURCE_LABEL, STATUS_CHIP, STATUS_LABEL, RequestStatus,
  dateTime, errorText, minutesLeft, money, timeOnly,
} from "@/lib/format";
import NewRequestModal from "@/components/NewRequestModal";
import PaymentPanel, { type PaymentRow, depositMissing, payChip } from "@/components/PaymentPanel";
import CancelModal from "@/components/CancelModal";
import SessionPanel, { type Session } from "@/components/SessionPanel";

type Nurse = { full_name: string; phone: string; gender: string | null };
type Offer = {
  id: string; status: string; sent_at: string; expires_at: string | null;
  whatsapp_sent_at: string | null; responded_at: string | null; nurses: Nurse | null;
};
export type Req = {
  id: string; code: number; status: RequestStatus; urgent: boolean; scheduled_at: string; source: string;
  admin_note: string | null; list_price: number | null; discount_amount: number; discount_reason: string | null;
  promo_code: string | null; subtotal: number | null; nurse_amount: number | null; partner_amount: number | null;
  company_amount: number | null; total: number | null; created_at: string;
  services: { name_ar: string; kind: string; hours: number } | null;
  patients: {
    full_name: string; age: number | null; gender: string | null; diagnosis: string | null; allergies: string | null;
    address: string; lat: number | null; lng: number | null; zones: { name_ar: string } | null; district?: string | null;
  } | null;
  customers: { full_name: string; phone: string } | null;
  partners: { name: string } | null;
  offers: Offer[];
  deposit_due: number; paid_amount: number; payment_status: string; deposit_waived_note: string | null;
  payments: PaymentRow[];
  package_id: number | null; sessions: number; every_days: number; unit_price: number | null;
  refund_due: number; refunded_amount: number; cancelled_by: string | null; cancel_reason: string | null;
  packages: { name_ar: string } | null;
  visits: Session[];
  price_confirmed_at: string | null; price_note: string | null; estimate_total: number | null;
};
type Suggestion = {
  nurse_id: string; full_name: string; category: string; distance_km: number | null;
  available: boolean; points: number; rating: number | null; score: number;
};

const SELECT = `id, code, status, urgent, scheduled_at, source, admin_note, list_price, discount_amount, discount_reason,
  promo_code, subtotal, nurse_amount, partner_amount, company_amount, total, created_at,
  deposit_due, paid_amount, payment_status, deposit_waived_note,
  package_id, sessions, every_days, unit_price, refund_due, refunded_amount, cancelled_by, cancel_reason,
  price_confirmed_at, price_note, estimate_total,
  packages(name_ar), visits(id, status, starts_at, ends_at, session_no, nurse_amount, nurse_id, open_since,
    nurses!visits_nurse_id_fkey(full_name, phone), shift_claims(id, status, created_at, nurses!shift_claims_nurse_id_fkey(full_name, phone))),
  payments(id, amount, method, status, source, reference, receipt_path, note, created_at, collected_by_nurse, kind),
  services(name_ar, kind, hours),
  patients(full_name, age, gender, diagnosis, allergies, address, lat, lng, district, zones(name_ar)),
  customers(full_name, phone),
  partners(name),
  offers(id, status, sent_at, expires_at, whatsapp_sent_at, responded_at, nurses(full_name, phone, gender))`;

const hasPending = (r: Req) => (r.payments || []).some((p) => p.status === "pending") || Number(r.refund_due) > Number(r.refunded_amount);
const TABS: { key: string; label: string; statuses: RequestStatus[]; only?: (r: Req) => boolean }[] = [
  { key: "pay", label: "💳 تحويلات واسترداد", statuses: ["new", "offered", "nurse_accepted", "confirmed", "in_progress", "completed", "cancelled"], only: hasPending },
  // the price depends on the case: these wait for management to set the final price
  { key: "price", label: "🔍 محتاجة سعر", statuses: ["new", "offered", "nurse_accepted"], only: (r) => !r.price_confirmed_at },
  { key: "new", label: "جديدة", statuses: ["new"] },
  { key: "offered", label: "مستنية رد الممرض", statuses: ["offered"] },
  { key: "accepted", label: "مستنية تأكيدك", statuses: ["nurse_accepted"] },
  { key: "active", label: "مؤكدة وجارية", statuses: ["confirmed", "in_progress"] },
  { key: "done", label: "خلصت", statuses: ["completed"] },
  { key: "cancelled", label: "ملغية", statuses: ["cancelled"] },
];

const VISIT_LABEL: Record<string, string> = { scheduled: "مستنية", confirmed: "مستنية", on_the_way: "في الطريق", arrived: "وصل", started: "شغال", handed_over: "اتسلّمت", completed: "خلصت", cancelled: "اتلغت", no_show: "ماحضرش" };
const FLOW: RequestStatus[] = ["new", "offered", "nurse_accepted", "confirmed", "in_progress", "completed"];

/** The offer that matters: the one a nurse took, otherwise the newest */
function latestOffer(r: Req) {
  const list = [...(r.offers || [])].sort((a, b) => b.sent_at.localeCompare(a.sent_at));
  return list.find((o) => o.status === "accepted" || o.status === "confirmed") || list[0];
}
function openOffers(r: Req) {
  return (r.offers || []).filter((o) => o.status === "sent").sort((a, b) => a.sent_at.localeCompare(b.sent_at));
}

export default function RequestsBoard() {
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Req[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("new");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [, setTick] = useState(0);

  const load = useCallback(async () => {
    const since = new Date(Date.now() - 14 * 86400000).toISOString();
    const { data, error } = await supabase
      .from("requests")
      .select(SELECT)
      .or(`status.not.in.(completed,cancelled),scheduled_at.gte.${since}`)
      .order("scheduled_at", { ascending: true })
      .limit(300);
    if (error) setError(errorText(error));
    else { setRows((data as unknown as Req[]) || []); setError(""); }
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    load();
    const channel = supabase
      .channel("admin-requests")
      .on("postgres_changes", { event: "*", schema: "public", table: "requests" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "offers" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "payments" }, () => load())
      .subscribe();
    const poll = setInterval(load, 60000);          // safety net if the live connection drops
    const clock = setInterval(() => setTick((t) => t + 1), 30000); // refresh "minutes left"
    return () => { supabase.removeChannel(channel); clearInterval(poll); clearInterval(clock); };
  }, [supabase, load]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const t of TABS) c[t.key] = rows.filter((r) => t.statuses.includes(r.status) && (!t.only || t.only(r))).length;
    return c;
  }, [rows]);

  const current = TABS.find((t) => t.key === tab)!;
  const list = rows.filter((r) => current.statuses.includes(r.status) && (!current.only || current.only(r)));
  const selected = rows.find((r) => r.id === selectedId) || null;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>الطلبات</h1>
          <div className="muted small">بتتحدث لوحدها أول ما يحصل أي تغيير</div>
        </div>
        <button className="btn btn-primary" onClick={() => setShowNew(true)}>+ طلب جديد</button>
      </div>

      {error && <div className="alert alert-danger" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="tabs" role="tablist">
        {TABS.filter((t) => t.key !== "pay" || counts.pay > 0).map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key}
            className={"tab" + (tab === t.key ? " active" : "")} onClick={() => setTab(t.key)}>
            {t.label} <span className="count">{counts[t.key] || 0}</span>
          </button>
        ))}
      </div>

      <div className="board">
        <div className="req-list">
          {loading && <div className="card empty">بيحمّل...</div>}
          {!loading && list.length === 0 && <div className="card empty">مفيش طلبات هنا</div>}
          {list.map((r) => <RequestRow key={r.id} r={r} selected={r.id === selectedId} onClick={() => setSelectedId(r.id)} />)}
        </div>
        <div>
          {selected
            ? <RequestDetail key={selected.id} r={selected} onChanged={load} />
            : <div className="card empty">اختار طلب من القايمة عشان تشوف تفاصيله</div>}
        </div>
      </div>

      {showNew && <NewRequestModal onClose={() => setShowNew(false)} onCreated={(id) => { setShowNew(false); setTab("new"); setSelectedId(id); load(); }} />}
    </>
  );
}

function RequestRow({ r, selected, onClick }: { r: Req; selected: boolean; onClick: () => void }) {
  const o = latestOffer(r);
  const left = o && o.status === "sent" ? minutesLeft(o.expires_at) : null;
  return (
    <div className={"card req-item" + (selected ? " selected" : "")} onClick={onClick} role="button" tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Enter") onClick(); }}>
      <div>
        <div className="row">
          <span className="title">#{r.code} · {r.packages?.name_ar || r.services?.name_ar}</span>
          {Number(r.sessions) > 1 && <span className="chip chip-brand">📦 {(r.visits || []).filter((v) => v.status === "completed").length}/{r.sessions}</span>}
          {r.urgent && <span className="chip chip-danger">عاجل</span>}
          {r.partners && <span className="chip">🤝 {r.partners.name}</span>}
          {!r.price_confirmed_at && r.status !== "cancelled" && <span className="chip chip-warning">🔍 سعر مبدئي</span>}
          {payChip(r) && <span className={"chip " + payChip(r)!.cls}>{payChip(r)!.text}</span>}
        </div>
        <div className="muted small">
          {r.customers?.full_name} <span className="ltr">{r.customers?.phone}</span> · المريض {r.patients?.full_name} · {[r.patients?.district, r.patients?.zones?.name_ar].filter(Boolean).join("، ") || "—"} · {dateTime(r.scheduled_at)}
        </div>
        {r.status === "offered" && openOffers(r).length > 1 ? (
          <div className="small">اتبعت لـ {openOffers(r).length} ممرضين: {openOffers(r).map((x) => x.nurses?.full_name).join("، ")}
            {left !== null && <span className="muted"> · فاضل {Math.max(left, 0)} دقيقة</span>}</div>
        ) : o && r.status !== "new" && (
          <div className="small">
            {o.nurses?.full_name}: {OFFER_LABEL[o.status] || o.status}
            {left !== null && <span className="muted"> · فاضل {Math.max(left, 0)} دقيقة{o.whatsapp_sent_at ? " · اتبعتله واتساب" : ""}</span>}
          </div>
        )}
      </div>
      <div style={{ textAlign: "left" }}>
        <span className={"chip " + STATUS_CHIP[r.status]}>{STATUS_LABEL[r.status]}</span>
        <div className="small" style={{ marginTop: 6 }}>{money(r.total)}</div>
      </div>
    </div>
  );
}

function RequestDetail({ r, onChanged }: { r: Req; onChanged: () => void }) {
  const supabase = supabaseBrowser();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [docs, setDocs] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState(r.admin_note || "");
  const [discount, setDiscount] = useState("");
  const [discountReason, setDiscountReason] = useState<"nearby" | "manual">("nearby");
  const [finalPrice, setFinalPrice] = useState(String(Math.round(Number(r.total || 0))));
  const [priceNote, setPriceNote] = useState(r.price_note || "");
  const canPrice = ["new", "offered", "nurse_accepted"].includes(r.status);
  const o = latestOffer(r);
  const canOffer = r.status === "new" || (r.status === "offered" && o?.status === "sent");
  const canDiscount = ["new", "offered", "nurse_accepted"].includes(r.status) && !r.promo_code && !r.package_id;
  const [cancelOpen, setCancelOpen] = useState(false);
  const [sessionOpen, setSessionOpen] = useState<Session | null>(null);
  const renew = () => {
    if (!confirm(`تعمل باقة جديدة لنفس الحالة تبدأ بعد آخر جلسة، وتتبعت لنفس الممرض؟`)) return;
    run(() => supabase.rpc("renew_package", { p_request: r.id }), "اتعمل طلب التجديد واتبعت لنفس الممرض. هتلاقيه في الطلبات الجديدة.");
  };
  const p = r.patients;

  useEffect(() => {
    if (!canOffer) return;
    supabase.rpc("suggest_nurses", { p_request: r.id, p_limit: 5 }).then(({ data, error }: { data: Suggestion[] | null; error: unknown }) => {
      if (error) setMsg({ kind: "danger", text: errorText(error) });
      else {
        setSuggestions(data || []);
        const ids = (data || []).map((x) => x.nurse_id);
        if (ids.length) supabase.from("nurses").select("id, docs_status").in("id", ids)
          .then(({ data: d }: { data: { id: string; docs_status: string }[] | null }) => setDocs(Object.fromEntries((d || []).map((x) => [x.id, x.docs_status]))));
      }
    });
  }, [supabase, r.id, canOffer]);

  async function run(fn: () => Promise<{ error: unknown }>, ok: string) {
    setBusy(true); setMsg(null);
    const { error } = await fn();
    setBusy(false);
    if (error) setMsg({ kind: "danger", text: errorText(error) });
    else { setMsg({ kind: "success", text: ok }); onChanged(); }
  }

  const sendOffer = () => picked && run(
    () => supabase.rpc("send_offer", { p_request: r.id, p_nurse: picked, p_note: note || null }),
    "اتبعت الطلب. الممرض هيوصله إشعار، ولو ماردش في نص ساعة هيتبعتله واتساب.",
  );
  const confirmMove = () => o && run(
    () => supabase.rpc("confirm_move", { p_offer: o.id }),
    "اتأكد. الممرض وصله العنوان ويقدر يتحرك.",
  );
  const recordReply = (available: boolean, offerId: string | undefined = o?.id) => offerId && run(
    () => supabase.rpc("record_offer_reply", { p_offer: offerId, p_available: available }),
    available ? "اتسجل إنه متاح. أكّد عليه يتحرك من الزرار تحت." : "اتسجل إنه مش متاح. الطلب رجع جديد، اختار حد تاني.",
  );
  const applyDiscount = () => run(
    () => supabase.rpc("apply_discount", { p_request: r.id, p_amount: Number(discount || 0), p_reason: discountReason }),
    Number(discount || 0) > 0 ? "اتعمل الخصم واتحسب السعر من جديد." : "اتشال الخصم.",
  );
  const setPrice = () => run(
    () => supabase.rpc("set_request_price", { p_request: r.id, p_total: Number(finalPrice || 0), p_note: priceNote || null }),
    "السعر النهائي اتسجل واتبعت للعميل على واتساب مع العربون المطلوب.",
  );
  const cancel = () => setCancelOpen(true);

  const priceForm = (
    <>
      <div className="grid-2">
        <div className="field"><label>السعر النهائي{Number(r.sessions) > 1 ? ` (للباقة كلها، ${r.sessions} ${r.services?.kind === "quick" ? "جلسة" : "يوم"})` : ""}</label>
          <input className="input" type="number" min={1} value={finalPrice} onChange={(e) => setFinalPrice(e.target.value)} /></div>
        <div className="field"><label>السبب (بيظهر للعميل)</label>
          <input className="input" value={priceNote} onChange={(e) => setPriceNote(e.target.value)} placeholder="مثلاً: جرحين سكر، الغيار بياخد وقت أطول" /></div>
      </div>
      <div className="small muted" style={{ margin: "4px 0 8px" }}>لو السعر زاد، أجر الممرض بيزيد بنفس النسبة. لو قل، أجره مابيقلش والفرق من نصيب قريب.</div>
      <button className="btn btn-sm btn-primary" disabled={busy || !Number(finalPrice)} onClick={setPrice}>{r.price_confirmed_at ? "عدّل السعر وابعته للعميل" : "ابعت السعر النهائي للعميل"}</button>
    </>
  );
  const step = FLOW.indexOf(r.status);
  const mapsUrl = p?.lat && p?.lng ? `https://maps.google.com/?q=${p.lat},${p.lng}` : null;

  return (
    <div className="card card-pad detail">
      <div className="row-between">
        <h2>طلب #{r.code}</h2>
        <span className={"chip " + STATUS_CHIP[r.status]}>{STATUS_LABEL[r.status]}</span>
      </div>
      {r.status !== "cancelled" && (
        <div className="steps" aria-hidden>{FLOW.slice(0, 5).map((s, i) => <span key={s} className={i <= step ? "on" : ""} />)}</div>
      )}
      {msg && <div className={"alert alert-" + msg.kind} style={{ marginTop: 10 }}>{msg.text}</div>}

      <div className="divider" />
      <dl className="kv">
        <dt>الخدمة</dt><dd>{r.services?.name_ar}{r.urgent && " · عاجل"}</dd>
        {r.packages && <><dt>الباقة</dt><dd>{r.packages.name_ar} · {r.sessions} {r.services?.kind === "quick" ? "جلسة" : "يوم"}{Number(r.every_days) > 1 ? " يوم بعد يوم" : ""} · {money(r.unit_price)} للجلسة</dd></>}
        {r.status === "cancelled" && r.cancel_reason && <><dt>سبب الإلغاء</dt><dd>{r.cancelled_by === "qareeb" ? "من قريب: " : "من العميل: "}{r.cancel_reason}</dd></>}
        <dt>الميعاد</dt><dd>{dateTime(r.scheduled_at)}</dd>
        <dt>المنطقة</dt><dd>{[p?.district, p?.zones?.name_ar].filter(Boolean).join("، ") || "—"}{p?.lat ? <> · <a target="_blank" rel="noreferrer" href={`https://maps.google.com/?q=${p.lat},${p.lng}`}>الخريطة</a></> : null}</dd>
        <dt>العنوان</dt><dd>{p?.address}{mapsUrl && <> · <a href={mapsUrl} target="_blank" rel="noreferrer">الخريطة</a></>}</dd>
        <dt>المريض</dt><dd>{p?.full_name}{p?.age ? `، ${p.age} سنة` : ""}</dd>
        {p?.diagnosis && <><dt>التشخيص</dt><dd>{p.diagnosis}</dd></>}
        {p?.allergies && <><dt>حساسية</dt><dd style={{ color: "var(--danger)", fontWeight: 600 }}>⚠️ {p.allergies}</dd></>}
        <dt>العميل</dt><dd>{r.customers?.full_name} · <a className="ltr" href={`tel:${r.customers?.phone}`}>{r.customers?.phone}</a></dd>
        <dt>المصدر</dt><dd>{SOURCE_LABEL[r.source] || r.source}{r.partners && ` · ${r.partners.name}`}</dd>
      </dl>

      <div className="divider" />
      <h3 className="section-title">الحساب</h3>
      {canPrice && !r.price_confirmed_at && (
        <div className="alert alert-warning" style={{ marginBottom: 10 }}>
          <div className="small" style={{ marginBottom: 8 }}><b>السعر ده مبدئي ({money(r.estimate_total)}).</b> راجع حالة المريض وحدد السعر النهائي، والعميل هيوصله على واتساب ومش هيدفع قبله.</div>
          {priceForm}
        </div>
      )}
      {canPrice && r.price_confirmed_at && (
        <details style={{ marginBottom: 10 }}>
          <summary className="small" style={{ cursor: "pointer", color: "var(--brand)", fontWeight: 600 }}>عدّل السعر النهائي</summary>
          <div style={{ marginTop: 10 }}>{priceForm}</div>
        </details>
      )}
      {Number(r.discount_amount) > 0 && (
        <>
          <div className="price-row"><span>السعر الأساسي</span><span>{money(r.list_price)}</span></div>
          <div className="price-row" style={{ color: "var(--success)" }}>
            <span>خصم ({r.discount_reason === "promo" ? `كود ${r.promo_code}` : r.discount_reason === "package" ? "الباقة" : r.discount_reason === "nearby" ? "ممرض قريب" : "من الإدارة"})</span>
            <span>-{money(r.discount_amount)}</span>
          </div>
        </>
      )}
      <div className="price-row"><span>الممرض</span><span>{money(r.nurse_amount)}</span></div>
      {Number(r.partner_amount) > 0 && <div className="price-row"><span>عمولة {r.partners?.name}</span><span>{money(r.partner_amount)}</span></div>}
      <div className="price-row"><span>صافي قريب</span><span>{money(r.company_amount)}</span></div>
      <div className="price-row total"><span>العميل يدفع</span><span>{money(r.total)}</span></div>

      {canDiscount && (
        <details style={{ marginTop: 10 }}>
          <summary className="small" style={{ cursor: "pointer", color: "var(--brand)", fontWeight: 600 }}>عمل خصم</summary>
          <div className="stack" style={{ marginTop: 10 }}>
            <div className="grid-2">
              <div className="field">
                <label>المبلغ (جنيه)</label>
                <input className="input" type="number" min={0} value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" />
              </div>
              <div className="field">
                <label>السبب</label>
                <select className="select" value={discountReason} onChange={(e) => setDiscountReason(e.target.value as "nearby" | "manual")}>
                  <option value="nearby">الممرض ساكن قريب (بيتقسم)</option>
                  <option value="manual">خصم من الإدارة (من نصيب قريب)</option>
                </select>
              </div>
            </div>
            <button className="btn btn-sm" disabled={busy} onClick={applyDiscount}>طبّق الخصم</button>
          </div>
        </details>
      )}

      <div className="divider" />
      <PaymentPanel r={r} onChanged={onChanged} />

      {r.status === "offered" && openOffers(r).length > 1 && (
        <>
          <div className="divider" />
          <h3 className="section-title">مستنيين رد {openOffers(r).length} ممرضين</h3>
          <div className="small muted" style={{ marginBottom: 8 }}>أول واحد يقول متاح بياخد الطلب، والباقيين بيتلغى عندهم. ولو كلمت حد بالتليفون سجّل رده هنا.</div>
          {openOffers(r).map((x) => (
            <div key={x.id} className="row-between" style={{ padding: "8px 0", borderBottom: "1px solid var(--border)" }}>
              <div><b>{x.nurses?.full_name}</b> · <a className="ltr" href={`tel:${x.nurses?.phone}`}>{x.nurses?.phone}</a>
                <div className="small muted">بيتقفل {x.expires_at ? timeOnly(x.expires_at) : "—"}{x.whatsapp_sent_at ? " · اتبعتله واتساب" : ""}</div></div>
              <div className="row" style={{ flexWrap: "nowrap" }}>
                <button className="btn btn-sm" disabled={busy} onClick={() => recordReply(true, x.id)}>✓ متاح</button>
                <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => recordReply(false, x.id)}>✗</button>
              </div>
            </div>
          ))}
        </>
      )}

      {o && r.status !== "new" && !(r.status === "offered" && openOffers(r).length > 1) && (
        <>
          <div className="divider" />
          <h3 className="section-title">الممرض</h3>
          <div className="row-between">
            <div>
              <b>{o.nurses?.full_name}</b> · <a className="ltr" href={`tel:${o.nurses?.phone}`}>{o.nurses?.phone}</a>
              <div className="small muted">
                {OFFER_LABEL[o.status]} · اتبعت {timeOnly(o.sent_at)}
                {o.status === "sent" && o.expires_at && ` · بيتقفل ${timeOnly(o.expires_at)}`}
                {o.whatsapp_sent_at && " · اتبعتله واتساب"}
              </div>
            </div>
          </div>
          {r.status === "offered" && o.status === "sent" && (
            <div className="stack" style={{ gap: 8, marginTop: 12 }}>
              <div className="small muted">كلمته بالتليفون؟ سجّل رده:</div>
              <div className="grid-2">
                <button className="btn btn-sm" disabled={busy} onClick={() => recordReply(true)}>✓ {o.nurses?.gender === "female" ? "متاحة" : "متاح"}</button>
                <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => recordReply(false)}>✗ {o.nurses?.gender === "female" ? "مش متاحة" : "مش متاح"}</button>
              </div>
            </div>
          )}
          {Number(r.sessions) <= 1 && (r.visits || []).length === 1 && ["scheduled", "confirmed"].includes(r.visits[0].status) && (
            <button className="btn btn-sm" style={{ marginTop: 10 }} onClick={() => setSessionOpen(r.visits[0])}>🔁 بدّل الممرض أو اعرضها على الممرضين</button>
          )}
          {r.status === "nurse_accepted" && o.status === "accepted" && depositMissing(r) && (
            <div className="alert alert-warning small" style={{ marginTop: 12 }}>
              العربون ({money(Number(r.deposit_due) - Number(r.paid_amount))}) لسه ماوصلش. أكّد التحويل من قسم الدفع فوق، أو اعفي العميل من العربون.
            </div>
          )}
          {r.status === "nurse_accepted" && o.status === "accepted" && (
            <button className="btn btn-primary btn-block" style={{ marginTop: 12 }} disabled={busy || depositMissing(r)} onClick={confirmMove}>
              أكّد {o.nurses?.gender === "female" ? "عليها تتحرك" : "عليه يتحرك"}
            </button>
          )}
        </>
      )}

      {canOffer && (
        <>
          <div className="divider" />
          <h3 className="section-title">{r.status === "offered" ? "ابعت لممرض تاني (هيتلغى عند اللي اتبعتلهم)" : "أنسب الممرضين"}</h3>
          {!suggestions && <div className="muted small">بيدوّر...</div>}
          {suggestions && suggestions.length === 0 && <div className="alert alert-warning">مفيش ممرض مناسب في المنطقة دي.</div>}
          <div className="stack" style={{ gap: 8 }}>
            {suggestions?.map((s) => (
              <label key={s.nurse_id} className={"nurse-option" + (picked === s.nurse_id ? " picked" : "")} style={{ cursor: "pointer" }}>
                <div>
                  <div className="row">
                    <input type="radio" name="nurse" checked={picked === s.nurse_id} onChange={() => setPicked(s.nurse_id)} />
                    <b>{s.full_name}</b>
                    <span className="chip">{CATEGORY_LABEL[s.category] || s.category}</span>
                    {docs[s.nurse_id] && docs[s.nurse_id] !== "approved" && <span className="chip chip-danger">ورقه مش متراجع</span>}
                  </div>
                  <div className="small muted">
                    {s.distance_km !== null ? `${s.distance_km} كم` : "المسافة مش معروفة"} · {s.points} نقطة{s.rating ? ` · ⭐ ${s.rating}` : ""}
                  </div>
                </div>
                <span className={"chip " + (s.available ? "chip-success" : "chip-warning")}>{s.available ? "متاح" : "مش مسجل متاح"}</span>
              </label>
            ))}
          </div>
          <div className="field" style={{ marginTop: 10 }}>
            <label>ملاحظة للممرض (اختياري)</label>
            <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثلاً: هات معاك بلاستر ورقي" />
          </div>
          <button className="btn btn-primary btn-block" style={{ marginTop: 10 }} disabled={!picked || busy} onClick={sendOffer}>
            ابعتله الطلب
          </button>
        </>
      )}

      {Number(r.sessions) > 1 && (r.visits || []).length > 0 && (
        <>
          <div className="divider" />
          <div className="row-between">
            <h3 className="section-title" style={{ margin: 0 }}>الجلسات</h3>
            {r.package_id && r.status !== "cancelled" && <button className="btn btn-sm" disabled={busy} onClick={renew}>↻ جدّد الباقة</button>}
          </div>
          <div className="small muted" style={{ margin: "4px 0" }}>دوس على أي جلسة تغيّر ممرضها أو تعرضها على الممرضين.</div>
          <div className="sessions-list">
            {[...r.visits].sort((a, b) => a.starts_at.localeCompare(b.starts_at)).map((v) => (
              <div key={v.id} className="row-between small" role="button" tabIndex={0} style={{ cursor: "pointer" }}
                onClick={() => setSessionOpen(v)} onKeyDown={(e) => { if (e.key === "Enter") setSessionOpen(v); }}>
                <span>جلسة {v.session_no ?? "—"} · {dateTime(v.starts_at)} · {v.nurses?.full_name || (v.open_since ? "معروضة 📣" : "⚠️ من غير ممرض")}
                  {(v.shift_claims || []).some((c) => c.status === "pending") && <span className="chip chip-warning" style={{ marginInlineStart: 6 }}>🙋 {(v.shift_claims || []).filter((c) => c.status === "pending").length}</span>}</span>
                <span className={"chip " + (v.status === "completed" ? "chip-success" : v.status === "cancelled" ? "chip-danger" : ["on_the_way", "arrived", "started"].includes(v.status) ? "chip-warning" : "")}>
                  {VISIT_LABEL[v.status] || v.status}
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      {!["completed", "cancelled"].includes(r.status) && (
        <>
          <div className="divider" />
          <button className="btn btn-danger btn-sm" disabled={busy} onClick={cancel}>{Number(r.sessions) > 1 && r.status === "in_progress" ? "إيقاف الباقة" : "إلغاء الطلب"}</button>
        </>
      )}
      {sessionOpen && <SessionPanel s={sessionOpen} title={`${r.patients?.full_name} · #${r.code}`} sessions={Number(r.sessions)}
        onClose={() => setSessionOpen(null)} onDone={onChanged} />}
      {cancelOpen && <CancelModal requestId={r.id} code={r.code} onClose={() => setCancelOpen(false)}
        onDone={(m) => { setCancelOpen(false); setMsg({ kind: "success", text: m }); onChanged(); }} />}
    </div>
  );
}
