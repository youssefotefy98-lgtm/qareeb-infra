"use client";

import { useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { CATEGORY_LABEL, OFFER_LABEL, SOURCE_LABEL, STATUS_CHIP, STATUS_LABEL, dateTime, errorText, minutesLeft, money, timeOnly, waLink } from "@/lib/format";
import { EVENT_LABEL, STAGES, VISIT_LABEL, ago, whenText } from "@/lib/admin";
import { clock, endText, workedText } from "@/lib/journey";
import { BRAND, SITE_URL } from "@/lib/site";
import PaymentPanel, { depositMissing } from "@/components/PaymentPanel";
import CancelModal from "@/components/CancelModal";
import SessionPanel, { type Session } from "@/components/SessionPanel";
import DeleteRequestModal from "./DeleteRequestModal";
import ReportsTab from "./ReportsTab";
import CasePanel, { CaseWishes } from "./CasePanel";
import Icon from "./icons";
import { useQueue } from "./QueueContext";
import { DECLINE_LABEL, latestOffer, moneyPending, openOffers, refundOwed, stageOf, type Req, type Suggestion } from "./request-data";

type Tab = "info" | "nurse" | "report" | "money" | "log";
type Event = { id: number; type: string; at: string; note: string | null; profiles: { full_name: string } | null };
const TABS: { key: Tab; label: string }[] = [{ key: "info", label: "الحالة" }, { key: "nurse", label: "الممرض" }, { key: "report", label: "التقرير" }, { key: "money", label: "الفلوس" }, { key: "log", label: "السجل" }];

/** One request in a side drawer: where it is, the one next step on top, then the details by subject */
export default function RequestDetail({ r, onClose, onChanged: changed, onDeleted }: { r: Req; onClose: () => void; onChanged: () => void; onDeleted: () => void }) {
  const supabase = supabaseBrowser();
  const { reload } = useQueue();
  const stage = stageOf(r);
  const urgent = (r.visits || []).find((v) => v.urgent_at && !v.urgent_closed_at);
  const reading = urgent ? undefined : (r.visits || []).find((v) => v.reading_alert_at && !v.reading_closed_at && !v.urgent_at);
  const [tab, setTab] = useState<Tab>(urgent || reading ? "report" : moneyPending(r) || refundOwed(r) ? "money" : stage === "nurse" ? "nurse" : "info");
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
  const [cancelOpen, setCancelOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [owner, setOwner] = useState(false);
  const [sessionOpen, setSessionOpen] = useState<Session | null>(null);
  const [events, setEvents] = useState<Event[] | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const onChanged = () => { changed(); reload(); };

  const o = latestOffer(r), waitingFor = openOffers(r), p = r.patients;
  const declined = (r.offers || []).filter((x) => x.status === "declined");
  const canPrice = ["new", "offered", "nurse_accepted"].includes(r.status);
  const canOffer = r.status === "new" || (r.status === "offered" && o?.status === "sent");
  const canDiscount = canPrice && !r.promo_code && !r.package_id;
  const female = o?.nurses?.gender === "female";
  const visits = [...(r.visits || [])].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const visit = visits.find((v) => ["on_the_way", "arrived", "started", "handed_over"].includes(v.status)) || visits.find((v) => ["scheduled", "confirmed"].includes(v.status));
  const who = visit ? visit.nurses : o?.nurses;                      // after a swap the visit knows who is really going
  const unit = r.services?.kind === "quick" ? "جلسة" : "يوم";
  const mapsUrl = p?.lat && p?.lng ? `https://maps.google.com/?q=${p.lat},${p.lng}` : null;

  // close with Escape, unless a window on top of the drawer is open
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !cancelOpen && !deleteOpen && !sessionOpen && !document.querySelector(".a-search")) onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose, cancelOpen, deleteOpen, sessionOpen]);
  useEffect(() => { box.current?.focus(); }, []);
  useEffect(() => { supabase.rpc("is_owner").then(({ data }: { data: boolean | null }) => setOwner(!!data)); }, [supabase]);

  useEffect(() => {
    if (!canOffer) return;
    supabase.rpc("suggest_nurses", { p_request: r.id, p_limit: 5 }).then(({ data, error }: { data: Suggestion[] | null; error: unknown }) => {
      if (error) { setMsg({ kind: "danger", text: errorText(error) }); return; }
      setSuggestions(data || []);
      const ids = (data || []).map((x) => x.nurse_id);
      if (ids.length) supabase.from("nurses").select("id, docs_status").in("id", ids)
        .then(({ data: d }: { data: { id: string; docs_status: string }[] | null }) => setDocs(Object.fromEntries((d || []).map((x) => [x.id, x.docs_status]))));
    });
  }, [supabase, r.id, canOffer]);

  useEffect(() => {
    if (tab !== "log") return;
    supabase.from("visit_events").select("id, type, at, note, profiles(full_name)").eq("request_id", r.id).order("at", { ascending: false }).limit(200)
      .then(({ data, error }: { data: unknown; error: unknown }) => { if (error) setMsg({ kind: "danger", text: errorText(error) }); setEvents((data as Event[]) || []); });
  }, [supabase, tab, r.id, r.updated_at]);

  async function run(fn: () => PromiseLike<{ error: unknown }>, ok: string) {
    setBusy(true); setMsg(null);
    const { error } = await fn();
    setBusy(false);
    if (error) setMsg({ kind: "danger", text: errorText(error) });
    else { setMsg({ kind: "success", text: ok }); onChanged(); }
  }
  const sendOffer = () => picked && run(() => supabase.rpc("send_offer", { p_request: r.id, p_nurse: picked, p_note: note || null }),
    "اتبعت الطلب. الممرض هيوصله إشعار، ولو ماردش في نص ساعة هيتبعتله واتساب.");
  const confirmMove = () => o && run(() => supabase.rpc("confirm_move", { p_offer: o.id }), "اتأكد. الممرض وصله العنوان ويقدر يتحرك.");
  const recordReply = (available: boolean, offerId: string) => run(() => supabase.rpc("record_offer_reply", { p_offer: offerId, p_available: available }),
    available ? "اتسجل إنه متاح." : "اتسجل إنه مش متاح.");
  const applyDiscount = () => run(() => supabase.rpc("apply_discount", { p_request: r.id, p_amount: Number(discount || 0), p_reason: discountReason }),
    Number(discount || 0) > 0 ? "اتعمل الخصم واتحسب السعر من جديد." : "اتشال الخصم.");
  const setPrice = () => run(() => supabase.rpc("set_request_price", { p_request: r.id, p_total: Number(finalPrice || 0), p_note: priceNote || null }),
    "السعر النهائي اتسجل واتبعت للعميل على واتساب مع المبلغ المطلوب.");
  const closeUrgent = () => urgent && run(() => supabase.rpc("close_patient_urgent", { p_visit: urgent.id }), "اتسجل إنك تابعت الحالة، واتشالت من القايمة.");
  const closeReading = () => reading && run(() => supabase.rpc("close_reading_alert", { p_visit: reading.id }), "اتسجل إنك تابعت القراءة، واتشالت من القايمة.");
  const renew = () => {
    if (!confirm("تعمل باقة جديدة لنفس الحالة تبدأ بعد آخر جلسة، وتتبعت لنفس الممرض؟")) return;
    run(() => supabase.rpc("renew_package", { p_request: r.id }), "اتعمل طلب التجديد واتبعت لنفس الممرض. هتلاقيه في الطلبات الشغالة.");
  };

  const priceForm = (
    <>
      <div className="grid-2">
        <div className="field"><label>السعر النهائي{Number(r.sessions) > 1 ? ` (للباقة كلها، ${r.sessions} ${unit})` : ""}</label>
          <input className="input" type="number" min={1} value={finalPrice} onChange={(e) => setFinalPrice(e.target.value)} /></div>
        <div className="field"><label>السبب (بيظهر للعميل)</label>
          <input className="input" value={priceNote} onChange={(e) => setPriceNote(e.target.value)} placeholder="مثلاً: جرحين سكر، الغيار بياخد وقت أطول" /></div>
      </div>
      <button className="btn btn-primary" disabled={busy || !Number(finalPrice)} onClick={setPrice}>{r.price_confirmed_at ? "عدّل السعر وابعته للعميل" : "ابعت السعر النهائي للعميل"}</button>
      <div className="small muted">لو السعر زاد، أجر الممرض بيزيد بنفس النسبة. لو قل، أجره مابيقلش والفرق من نصيب {BRAND.ar}.</div>
    </>
  );

  // the one thing to do now
  const next = (() => {
    if (urgent) return { alert: true, title: "حالة المريض عاجلة", text: `اتكتبت في التقرير ${ago(urgent.urgent_at)}. كلّم أهل المريض والممرض، ولو فيه خطر الإسعاف 123.`, action: <div className="row">
      <a className="btn btn-primary" href={`tel:${r.customers?.phone}`}><Icon name="phone" size={16} />كلّم الأسرة</a>
      {urgent.nurses && <a className="btn" href={`tel:${urgent.nurses.phone}`}><Icon name="phone" size={16} />كلّم {urgent.nurses.full_name}</a>}
      <button className="btn" disabled={busy} onClick={closeUrgent}>اتابعت</button></div> };
    if (reading) return { alert: true, title: `قراءة برّه الحدود: ${reading.reading_alert}`, text: `اتسجلت ${ago(reading.reading_alert_at)}. اتأكد من الممرض إنه قاس صح، وبلّغ أهل المريض يعرضوها على الطبيب المعالج.`, action: <div className="row">
      {reading.nurses && <a className="btn btn-primary" href={`tel:${reading.nurses.phone}`}><Icon name="phone" size={16} />كلّم {reading.nurses.full_name}</a>}
      <a className="btn" href={`tel:${r.customers?.phone}`}><Icon name="phone" size={16} />كلّم الأسرة</a>
      <button className="btn" disabled={busy} onClick={closeReading}>اتابعت</button></div> };
    if (refundOwed(r)) return { title: `رجّع ${money(Number(r.refund_due) - Number(r.refunded_amount))} للعميل`, text: "رجّع الفلوس بنفس طريقة الدفع، وبعدين سجّلها.", action: <button className="btn btn-primary" onClick={() => setTab("money")}>سجّل الاسترداد</button> };
    if (moneyPending(r)) return { title: "فيه تحويل مستني تأكيدك", text: "اتأكد إن المبلغ وصل الحساب، وبعدين أكّده من الفلوس.", action: tab !== "money" && <button className="btn btn-primary" onClick={() => setTab("money")}>راجع التحويل</button> };
    if (stage === "price") return { title: "حدد السعر النهائي", text: <>السعر ده مبدئي ({money(r.estimate_total)}). العميل مش هيدفع غير لما يوصله السعر النهائي.</>, action: priceForm };
    if (stage === "nurse") return r.status === "new"
      ? { title: "اختار ممرض", text: "مفيش ممرض عنده الطلب دلوقتي.", action: tab !== "nurse" && <button className="btn btn-primary" onClick={() => setTab("nurse")}>شوف أنسب الممرضين</button> }
      : { title: waitingFor.length === 1 ? `مستنيين رد ${waitingFor[0].nurses?.full_name}` : `مستنيين رد ${waitingFor.length} ممرضين`, text: `اتبعتلهم ${ago(waitingFor[0]?.sent_at)}. أول واحد يقول متاح بياخد الطلب.`, action: tab !== "nurse" && <button className="btn" onClick={() => setTab("nurse")}>كلمهم أو اختار غيرهم</button> };
    if (stage === "deposit") {
      const left = Number(r.deposit_due) - Number(r.paid_amount);
      const text = `أهلاً ${r.customers?.full_name || ""}، معاك ${BRAND.ar}. الممرض جاهز لطلب رقم ${r.code}، وفاضل تحويل ${money(left)} عشان نأكد الميعاد. التفاصيل وطريقة الدفع هنا: ${SITE_URL}/t/${r.track_token}`;
      return { title: `العميل لسه مادفعش ${money(left)}`, text: `${o?.nurses?.full_name} ${female ? "جاهزة" : "جاهز"}، والحركة بتتأكد بعد ما الفلوس توصل.`, action: <div className="row"><a className="btn btn-primary" target="_blank" rel="noreferrer" href={waLink(r.customers?.phone, text) || "#"}><Icon name="chat" size={16} />فكّره على واتساب</a><button className="btn" onClick={() => setTab("money")}>سجّل دفع أو إعفاء</button></div> };
    }
    if (stage === "confirm") return { title: `${o?.nurses?.full_name} ${female ? "متاحة والفلوس تمام" : "متاح والفلوس تمام"}`, text: "أول ما تأكد هيوصله العنوان، والعميل يعرف مين جاي.", action: <button className="btn btn-primary" disabled={busy} onClick={confirmMove}>أكّد {female ? "عليها تتحرك" : "عليه يتحرك"}</button> };
    if (stage === "upcoming" || stage === "active") {
      const mins = visit ? minutesLeft(visit.starts_at) : null;
      const waiting = !!visit && ["scheduled", "confirmed"].includes(visit.status);
      const risky = waiting && mins !== null && mins <= 60;
      return { alert: risky || !who || !!visit?.nurse_out_at, title: visit?.nurse_out_at ? "الممرض اعتذر، والأسرة اتبلغت" : !who ? "الزيارة الجاية من غير ممرض" : risky ? `${who.full_name} لسه ماتحركش` : waiting ? `الزيارة ${ago(visit!.starts_at)}` : `${who.full_name}: ${VISIT_LABEL[visit?.status || ""] || "شغال"}`,
        text: visit ? `الميعاد ${whenText(visit.starts_at)}${waiting && who && !visit.nurse_out_at ? (visit.nurse_confirmed_at ? "، وأكد إنه جاي" : visit.confirm_asked_at ? "، ولسه ماأكدش إنه جاي" : "") : ""}${visit.started_at ? `. بدأ ${clock(visit.started_at)}${visit.due_at ? ` وبيخلص ${endText(visit.due_at)}` : ""}` : ""}` : "", action: <div className="row">
          {who && <a className={"btn" + (risky ? " btn-primary" : "")} href={`tel:${who.phone}`}><Icon name="phone" size={16} />كلم {who.full_name}</a>}
          {visit && (waiting || ["on_the_way", "arrived"].includes(visit.status)) && <button className={"btn" + (!who ? " btn-primary" : "")} onClick={() => setSessionOpen(visit)}>{who ? "بدّل الممرض" : "حط ممرض"}</button>}</div> };
    }
    const owes = Number(r.total) - Number(r.paid_amount) - Number(r.refunded_amount);
    if (r.status === "completed" && owes > 0 && r.payment_status !== "waived") return { title: `باقي ${money(owes)} على العميل`, text: "الزيارة خلصت والفلوس لسه ماكملتش.", action: tab !== "money" && <button className="btn btn-primary" onClick={() => setTab("money")}>سجّل الدفع</button> };
    return null;
  })() as { title: string; text: React.ReactNode; action: React.ReactNode; alert?: boolean } | null;

  const step = STAGES.findIndex((s) => s.key === stage);

  return (
    <div className="a-drawer-back" onClick={onClose}>
      <aside ref={box} tabIndex={-1} className="a-drawer" role="dialog" aria-modal="true" aria-label={`طلب رقم ${r.code}`} onClick={(e) => e.stopPropagation()}>
        <header className="a-drawer-head">
          <div>
            <h2>{p?.full_name}{p?.age ? <span className="muted">، {p.age} سنة</span> : null}</h2>
            <div className="muted">#{r.code} · {r.packages?.name_ar || r.services?.name_ar} · {whenText(r.scheduled_at)}</div>
          </div>
          <button className="a-icon-btn" onClick={onClose} aria-label="قفل"><Icon name="close" /></button>
        </header>

        <div className="a-drawer-body">
          {stage ? (
            <ol className="a-steps">{STAGES.map((s, i) => <li key={s.key} className={i < step ? "done" : i === step ? "now" : ""} aria-current={i === step ? "step" : undefined}>{s.label}</li>)}</ol>
          ) : <span className={"chip " + STATUS_CHIP[r.status]}>{STATUS_LABEL[r.status]}{r.status === "cancelled" && r.cancel_reason ? `، ${r.cancelled_by === "qareeb" ? `من ${BRAND.ar}` : "من العميل"}: ${r.cancel_reason}` : ""}</span>}

          {msg && <div className={"alert alert-" + msg.kind} role="status">{msg.text}</div>}
          {next && <section className={"a-next" + (next.alert ? " alert-now" : "")}><h3>{next.title}</h3>{next.text && <p>{next.text}</p>}{next.action}</section>}

          <div className="a-dtabs" role="tablist">
            {TABS.map((t) => <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}>{t.label}{t.key === "money" && (moneyPending(r) || refundOwed(r)) && <i className="a-dot" />}</button>)}
          </div>

          {tab === "info" && (
            <>
              {Number(r.sessions) <= 1 && visits.filter((v) => v.started_at).map((v) => (
                <button key={v.id} className="a-session" onClick={() => setSessionOpen(v)}><span><b>الوقت الفعلي</b><span className={v.end_reason ? "a-bad" : ""}>{workedText(v.started_at, v.ended_at)}{v.end_reason ? "، بدري" : ""}</span></span><span className="small">التفاصيل</span></button>
              ))}
              {p?.allergies && <div className="alert alert-danger"><b>حساسية:</b> {p.allergies}</div>}
              <dl className="kv">
                {p?.diagnosis && <><dt>التشخيص</dt><dd>{p.diagnosis}</dd></>}
                <dt>العنوان</dt><dd>{p?.address}<div className="muted small">{[p?.district, p?.zones?.name_ar].filter(Boolean).join("، ")}{mapsUrl && <> · <a href={mapsUrl} target="_blank" rel="noreferrer">افتح الخريطة</a></>}</div></dd>
                <dt>الميعاد</dt><dd>{dateTime(r.scheduled_at)}{r.urgent && <> <span className="chip chip-danger">عاجل</span></>}</dd>
                {r.packages && <><dt>الباقة</dt><dd>{r.sessions} {unit}{Number(r.every_days) > 1 ? "، يوم بعد يوم" : ""} · {money(r.unit_price)} لكل {unit}</dd></>}
                {r.customer_note && <><dt>ملاحظة العميل</dt><dd>{r.customer_note}</dd></>}
                <dt>المصدر</dt><dd>{SOURCE_LABEL[r.source] || (r.source === "bot" ? "البوت" : r.source)}{r.partners && ` · ${r.partners.name}`} · {ago(r.created_at)}</dd>
              </dl>
              <CasePanel requestId={r.id} stamp={r.updated_at} />
              <div className="a-person">
                <div><b>{r.customers?.full_name}</b><span className="muted small">اللي طلب الخدمة · <bdi className="ltr">{r.customers?.phone}</bdi></span></div>
                <a className="btn btn-sm" href={`tel:${r.customers?.phone}`}><Icon name="phone" size={15} />كلمه</a>
                <a className="btn btn-sm" href={waLink(r.customers?.phone) || "#"} target="_blank" rel="noreferrer"><Icon name="chat" size={15} />واتساب</a>
              </div>
              {r.local_phone && <div className="a-person">
                <div><b>{r.local_name || "حد في مصر"}</b><span className="muted small">نكلمه يوم الزيارة، لأن اللي حجز برّه مصر · <bdi className="ltr">{r.local_phone}</bdi></span></div>
                <a className="btn btn-sm" href={`tel:${r.local_phone}`}><Icon name="phone" size={15} />كلمه</a>
                <a className="btn btn-sm" href={waLink(r.local_phone) || "#"} target="_blank" rel="noreferrer"><Icon name="chat" size={15} />واتساب</a>
              </div>}
              <a className="small" href={`${SITE_URL}/t/${r.track_token}`} target="_blank" rel="noreferrer">شوف صفحة المتابعة زي ما العميل شايفها</a>
              <div className="row a-cancel">
                {!["completed", "cancelled"].includes(r.status) && (
                  <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => setCancelOpen(true)}>{Number(r.sessions) > 1 && r.status === "in_progress" ? "إيقاف الباقة" : "إلغاء الطلب"}</button>
                )}
                {owner && <button className="btn btn-sm" disabled={busy} onClick={() => setDeleteOpen(true)}>مسح الطلب نهائي</button>}
              </div>
            </>
          )}

          {tab === "nurse" && (
            <>
              <CaseWishes requestId={r.id} stamp={r.updated_at} />
              {who && !waitingFor.length && (
                <div className="a-person">
                  <div><b>{who.full_name}</b><span className="muted small">{visit ? VISIT_LABEL[visit.status] : o ? OFFER_LABEL[o.status] : ""}{o?.responded_at ? ` · رد ${timeOnly(o.responded_at)}` : ""}</span></div>
                  <a className="btn btn-sm" href={`tel:${who.phone}`}><Icon name="phone" size={15} />كلمه</a>
                  {Number(r.sessions) <= 1 && visit && ["scheduled", "confirmed"].includes(visit.status) && <button className="btn btn-sm" onClick={() => setSessionOpen(visit)}>بدّل الممرض</button>}
                  {Number(r.sessions) <= 1 && visit && ["on_the_way", "arrived", "started", "handed_over"].includes(visit.status) && <button className="btn btn-sm" onClick={() => setSessionOpen(visit)}>اقفل الزيارة</button>}
                </div>
              )}
              {r.status === "nurse_accepted" && o?.status === "accepted" && (
                <button className="btn btn-sm" disabled={busy} style={{ alignSelf: "flex-start" }}
                  onClick={() => confirm(`${o.nurses?.full_name} اعتذر بعد ما وافق؟ الطلب هيرجع يدوّر على ممرض تاني.`) && recordReply(false, o.id)}>اعتذر بعد ما وافق</button>
              )}
              {r.status === "nurse_accepted" && depositMissing(r) && <div className="small muted">الحركة بتتأكد بعد ما الدفعة المطلوبة توصل.</div>}
              {waitingFor.length > 0 && (
                <section>
                  <h3 className="section-title">مستنيين ردهم</h3>
                  {waitingFor.map((x) => (
                    <div key={x.id} className="a-person">
                      <div><b>{x.nurses?.full_name}</b><span className="muted small">العرض بيتقفل {x.expires_at ? ago(x.expires_at) : "—"}{x.whatsapp_sent_at ? " · اتبعتله واتساب" : ""}</span></div>
                      <a className="btn btn-sm" href={`tel:${x.nurses?.phone}`}><Icon name="phone" size={15} />كلمه</a>
                      <button className="btn btn-sm" disabled={busy} onClick={() => recordReply(true, x.id)}>متاح</button>
                      <button className="btn btn-sm" disabled={busy} onClick={() => recordReply(false, x.id)}>مش متاح</button>
                    </div>
                  ))}
                  <div className="small muted" style={{ marginTop: 6 }}>لو كلمت حد بالتليفون، سجّل رده من هنا.</div>
                </section>
              )}
              {canPrice && declined.length > 0 && (
                <section>
                  <h3 className="section-title">اعتذروا ({declined.length})</h3>
                  {declined.map((x) => <div key={x.id} className="price-row"><span>{x.nurses?.full_name}</span><span className="muted small">{x.decline_reason ? DECLINE_LABEL[x.decline_reason] || "سبب تاني" : "من غير سبب"}</span></div>)}
                </section>
              )}
              {r.chosen && canPrice && (
                <div className="alert alert-info small">⭐ العميل اختار <b>{r.chosen.full_name}</b> بنفسه{r.chosen_only ? "، ومش عايز حد غيره. لو هتبعت لحد تاني كلّمه الأول." : ". لو اعتذر، بنسأل أقرب المتاحين."}</div>
              )}
              {canOffer && (
                <section className="stack" style={{ gap: 8 }}>
                  <h3 className="section-title" style={{ margin: 0 }}>{r.status === "offered" ? "ابعت لممرض تاني (العرض بيتلغى عند الباقيين)" : "أنسب الممرضين"}</h3>
                  {!suggestions && <div className="muted small">بيدوّر...</div>}
                  {suggestions?.length === 0 && <div className="alert alert-warning">مفيش ممرض مناسب في المنطقة دي. راجع إتاحة الممرضين أو مناطقهم.</div>}
                  {suggestions?.map((s) => (
                    <label key={s.nurse_id} className={"nurse-option" + (picked === s.nurse_id ? " picked" : "")} style={{ cursor: "pointer" }}>
                      <div>
                        <div className="row"><input type="radio" name="nurse" checked={picked === s.nurse_id} onChange={() => setPicked(s.nurse_id)} /><b>{s.full_name}</b><span className="small muted">{CATEGORY_LABEL[s.category] || s.category}</span>
                          {docs[s.nurse_id] && docs[s.nurse_id] !== "approved" && <span className="chip chip-danger">ورقه مش متراجع</span>}</div>
                        <div className="small muted">{s.distance_km !== null ? `${s.distance_km} كم` : "المسافة مش معروفة"} · {s.points} نقطة{s.rating ? ` · تقييم ${s.rating}` : ""}</div>
                      </div>
                      <span className={"chip " + (s.available ? "chip-success" : "chip-warning")}>{s.available ? "متاح" : "مش مسجل متاح"}</span>
                    </label>
                  ))}
                  {!!suggestions?.length && <>
                    <div className="field"><label>ملاحظة للممرض (اختياري)</label><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثلاً: هات معاك بلاستر ورقي" /></div>
                    <button className="btn btn-primary" disabled={!picked || busy} onClick={sendOffer}>ابعتله الطلب</button>
                  </>}
                </section>
              )}
              {Number(r.sessions) > 1 && visits.length > 0 && (
                <section>
                  <div className="row-between"><h3 className="section-title" style={{ margin: 0 }}>الجلسات ({visits.filter((v) => v.status === "completed").length} من {r.sessions})</h3>
                    {r.package_id && r.status !== "cancelled" && <button className="btn btn-sm" disabled={busy} onClick={renew}>جدّد الباقة</button>}</div>
                  <div className="small muted" style={{ margin: "4px 0" }}>دوس على أي جلسة تغيّر ممرضها أو تعرضها على الممرضين.</div>
                  {visits.map((v) => {
                    const claims = (v.shift_claims || []).filter((c) => c.status === "pending").length;
                    return (
                      <button key={v.id} className="a-session" onClick={() => setSessionOpen(v)}>
                        <span><b>{v.session_no ?? "—"}</b>{dateTime(v.starts_at)}<span className={v.nurses ? "muted" : "a-bad"}>{v.nurses?.full_name || (v.open_since ? "معروضة على الممرضين" : "من غير ممرض")}</span>{v.started_at && <span className={v.end_reason ? "a-bad" : ""}>{workedText(v.started_at, v.ended_at)}{v.end_reason ? "، بدري" : ""}</span>}</span>
                        {claims > 0 ? <span className="chip chip-warning">{claims} عايز ياخدها</span> : <span className={"chip " + (v.status === "completed" ? "chip-success" : v.status === "cancelled" ? "chip-danger" : "")}>{VISIT_LABEL[v.status] || v.status}</span>}
                      </button>
                    );
                  })}
                </section>
              )}
              {!who && !canOffer && visits.length === 0 && <div className="muted">مفيش ممرض على الطلب ده.</div>}
            </>
          )}

          {tab === "report" && <ReportsTab requestId={r.id} patientId={p?.id} sessions={Number(r.sessions)} stamp={r.updated_at + visits.map((v) => v.status).join()} />}

          {tab === "money" && (
            <>
              <section>
                {Number(r.discount_amount) > 0 && <>
                  <div className="price-row"><span>السعر الأساسي</span><span>{money(r.list_price)}</span></div>
                  <div className="price-row" style={{ color: "var(--success)" }}><span>خصم ({r.discount_reason === "promo" ? `كود ${r.promo_code}` : r.discount_reason === "package" ? "الباقة" : r.discount_reason === "nearby" ? "ممرض قريب" : "من الإدارة"})</span><span>-{money(r.discount_amount)}</span></div>
                </>}
                <div className="price-row"><span>الممرض</span><span>{money(r.nurse_amount)}</span></div>
                {Number(r.partner_amount) > 0 && <div className="price-row"><span>عمولة {r.partners?.name}</span><span>{money(r.partner_amount)}</span></div>}
                <div className="price-row"><span>صافي {BRAND.ar}</span><span>{money(r.company_amount)}</span></div>
                <div className="price-row total"><span>العميل يدفع{r.price_confirmed_at ? "" : " (سعر مبدئي)"}</span><span>{money(r.total)}</span></div>
                {canPrice && r.price_confirmed_at && <details className="a-details"><summary>عدّل السعر النهائي</summary><div className="stack">{priceForm}</div></details>}
                {canDiscount && (
                  <details className="a-details"><summary>اعمل خصم</summary>
                    <div className="stack">
                      <div className="grid-2">
                        <div className="field"><label>المبلغ (جنيه)</label><input className="input" type="number" min={0} value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" /></div>
                        <div className="field"><label>السبب</label><select className="select" value={discountReason} onChange={(e) => setDiscountReason(e.target.value as "nearby" | "manual")}>
                          <option value="nearby">الممرض ساكن قريب (بيتقسم)</option><option value="manual">خصم من الإدارة (من نصيب {BRAND.ar})</option></select></div>
                      </div>
                      <button className="btn btn-sm" disabled={busy} onClick={applyDiscount}>طبّق الخصم</button>
                    </div>
                  </details>
                )}
              </section>
              <div className="divider" style={{ margin: 0 }} />
              <div><PaymentPanel r={r} onChanged={onChanged} /></div>
            </>
          )}

          {tab === "log" && (
            <ol className="a-log">
              {!events && <li className="muted">بيحمّل...</li>}
              {events?.map((e) => (
                <li key={e.id} className={["emergency", "patient_urgent", "reading_alert", "nurse_out", "nurse_problem", "nurse_late", "not_moving", "not_confirmed", "penalty", "shift_early", "cancelled", "payment_rejected"].includes(e.type) ? "bad" : ""}>
                  <b>{EVENT_LABEL[e.type] || "تحديث على الطلب"}</b>
                  <span className="muted small">{whenText(e.at)}{e.profiles?.full_name ? ` · ${e.profiles.full_name}` : ""}</span>
                  {e.note && <span className="small">{/^\d+(\.\d+)?$/.test(e.note) ? money(e.note) : e.note}</span>}
                </li>
              ))}
              {events && <li><b>الطلب اتسجل</b><span className="muted small">{whenText(r.created_at)} · {SOURCE_LABEL[r.source] || (r.source === "bot" ? "البوت" : r.source)}</span></li>}
            </ol>
          )}
        </div>
      </aside>
      <div onClick={(e) => e.stopPropagation()}>
        {sessionOpen && <SessionPanel s={visits.find((v) => v.id === sessionOpen.id) || sessionOpen} title={`${p?.full_name} · #${r.code}`} sessions={Number(r.sessions)} onClose={() => setSessionOpen(null)} onDone={onChanged} />}
        {deleteOpen && <DeleteRequestModal requestId={r.id} code={r.code} onClose={() => setDeleteOpen(false)} onDone={() => { reload(); onDeleted(); }} />}
        {cancelOpen && <CancelModal requestId={r.id} code={r.code} onClose={() => setCancelOpen(false)} onDone={(m) => { setCancelOpen(false); setMsg({ kind: "success", text: m }); onChanged(); }} />}
      </div>
    </div>
  );
}
