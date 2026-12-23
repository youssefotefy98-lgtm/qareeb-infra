"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { dateTime, errorText, money, waLink } from "@/lib/format";
import PaymentCard, { type Payment } from "./PaymentCard";
import CancelBox, { type Quote } from "./CancelBox";
import InstallApp from "@/components/InstallApp";

type Track = {
  code: number; status: string; service: string; hours: number; scheduled_at: string; zone: string | null;
  total: number | null; list_price: number | null; discount: number;
  nurse: { name: string; gender: string | null; rating: number | null } | null;
  visit_status: string | null; steps: Record<string, string>; can_rate: boolean; rated: number | null;
  payment: Payment;
  package: string | null; sessions: number; every_days: number; unit_price: number | null; sessions_done: number; next_session: string | null;
  can_cancel: boolean; cancel_quote: Quote | null; cancelled_by: string | null; refund_due: number; refunded: number;
  price_confirmed?: boolean; price_note?: string | null;
};

export default function TrackView({ token }: { token: string }) {
  const supabase = supabaseBrowser();
  const params = useSearchParams();
  const [t, setT] = useState<Track | null | undefined>(undefined);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [wa, setWa] = useState<string | null>(null);
  useEffect(() => { supabase.rpc("public_contact").then(({ data }: { data: { whatsapp: string | null } | null }) => setWa(data?.whatsapp || null)); }, [supabase]);

  const load = useCallback(async () => {
    const { data } = await supabase.rpc("public_track", { p_token: token });
    setT((data as Track) || null);
  }, [supabase, token]);

  useEffect(() => {
    load();
    const id = setInterval(load, 30000);
    return () => clearInterval(id);
  }, [load]);

  if (t === undefined) return <div className="m-shell"><div className="m-body"><div className="m-card empty">بيحمّل...</div></div></div>;
  if (t === null) return <div className="m-shell"><div className="m-body"><div className="m-card empty">اللينك ده مش صحيح.</div></div></div>;

  const female = t.nurse?.gender === "female";
  const who = t.nurse ? `${female ? "الممرضة" : "الممرض"} ${t.nurse.name}` : "الممرض";
  // the price depends on the case: until management sets it, nothing is due and no amount is shown
  const reviewing = t.price_confirmed === false && t.status !== "cancelled";
  const STEPS = [
    { key: "received", label: "استلمنا طلبك", done: true, at: null as string | null },
    { key: "price", label: reviewing ? "بنراجع الحالة ونحدد السعر" : "السعر النهائي اتحدد ✓", done: !reviewing, at: null as string | null },
    ...(!reviewing && t.payment?.required && Number(t.payment.deposit_due) > 0 && t.payment.status !== "waived"
      ? [{ key: "paid", label: Number(t.payment.deposit_left) > 0 ? `مستنيين ${Number(t.sessions) > 1 ? "دفع أول أسبوع" : "العربون"} (${money(t.payment.deposit_left)})` : `${Number(t.sessions) > 1 ? "أول أسبوع اتدفع" : "العربون وصل"} ✓`, done: Number(t.payment.deposit_left) <= 0, at: null as string | null }]
      : []),
    { key: "admin_confirmed", label: t.nurse ? `${who} هي اللي جاية` : "بنختارلك أقرب ممرض", done: !!t.steps.admin_confirmed, at: t.steps.admin_confirmed },
    { key: "on_the_way", label: "في الطريق ليك", done: !!t.steps.on_the_way, at: t.steps.on_the_way },
    { key: "arrived", label: "وصل", done: !!t.steps.arrived, at: t.steps.arrived },
    { key: "completed", label: "الزيارة خلصت", done: !!t.steps.completed, at: t.steps.completed },
  ];
  const confirmStep = STEPS.find((x) => x.key === "admin_confirmed");
  if (!female && t.nurse && confirmStep) confirmStep.label = `${who} هو اللي جاي`;
  const cancelled = t.status === "cancelled";
  // the deposit is what the customer must do now, so it goes first
  const depositFirst = !cancelled && !reviewing && !!t.payment?.required && Number(t.payment.deposit_left) > 0 && t.payment.status !== "waived";

  async function rate() {
    setMsg(null);
    const { error } = await supabase.rpc("public_rate", { p_token: token, p_stars: stars, p_comment: comment || null });
    if (error) setMsg({ kind: "danger", text: errorText(error) });
    else { setMsg({ kind: "success", text: "شكراً على تقييمك 💚" }); load(); }
  }

  const link = typeof window !== "undefined" ? window.location.href.split("?")[0] : "";

  return (
    <div className="m-shell" style={{ paddingBottom: 24 }}>
      <header className="m-head">
        <div className="row-between">
          <div><div className="sub">طلب #{t.code}</div><h1>{t.package || t.service}</h1></div>
          <img src="/logo-mark.svg" alt="" width={40} height={40} style={{ background: "#fff", borderRadius: 12, padding: 4 }} />
        </div>
        <div className="sub" style={{ marginTop: 6 }}>{dateTime(t.scheduled_at)}{t.zone ? ` · ${t.zone}` : ""}</div>
      </header>
      <div className="m-body">
        {params.get("new") && !cancelled && (
          <div className="alert alert-success">
            طلبك اتسجل ✓ احفظ اللينك ده عشان تتابع منه.
            <button className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => { navigator.clipboard.writeText(link); setCopied(true); }}>{copied ? "اتنسخ ✓" : "انسخ اللينك"}</button>
          </div>
        )}
        {t.payment && depositFirst && <PaymentCard token={token} code={t.code} p={t.payment} requestStatus={t.status} onDone={load} sessions={Number(t.sessions) || 1} />}
        {cancelled ? (
          <div className="alert alert-danger">
            {t.cancelled_by === "qareeb" ? "للأسف اضطرينا نلغي الطلب ده، ونعتذر عن ده." : "الطلب ده اتلغى."}
            {Number(t.refund_due) > 0 && (Number(t.refunded) >= Number(t.refund_due)
              ? <div style={{ marginTop: 6 }}>✓ رجّعنالك {money(t.refunded)}.</div>
              : <div style={{ marginTop: 6 }}>هيرجعلك <b>{money(Number(t.refund_due) - Number(t.refunded))}</b> خلال 7 أيام بنفس طريقة الدفع.</div>)}
            <div className="small" style={{ marginTop: 6 }}>لو محتاج حاجة كلمنا.</div>
          </div>
        ) : (
          <div className="m-card">
            {STEPS.map((s, i) => (
              <div key={s.key} className="row" style={{ alignItems: "flex-start", gap: 12, paddingBottom: i < STEPS.length - 1 ? 14 : 0 }}>
                <span style={{ width: 22, height: 22, borderRadius: 999, flexShrink: 0, marginTop: 2, display: "grid", placeItems: "center", fontSize: 12, color: "#fff", background: s.done ? "var(--brand)" : "var(--border)" }}>{s.done ? "✓" : ""}</span>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: s.done ? 700 : 500, color: s.done ? "var(--ink)" : "var(--ink-muted)" }}>{s.label}</div>
                  {s.at && <div className="small muted">الساعة {s.at}</div>}
                </div>
              </div>
            ))}
          </div>
        )}

        {Number(t.sessions) > 1 && !cancelled && (
          <div className="m-card">
            <div className="row-between"><b>الباقة</b><span className="small muted">{t.sessions_done} من {t.sessions} خلصت</span></div>
            <div className="steps" aria-hidden style={{ marginTop: 8 }}>{Array.from({ length: Math.min(Number(t.sessions), 30) }, (_, i) => <span key={i} className={i < Number(t.sessions_done) ? "on" : ""} />)}</div>
            {t.next_session && <div className="small" style={{ marginTop: 8 }}>الجلسة الجاية: {dateTime(t.next_session)}</div>}
          </div>
        )}

        {t.nurse?.rating && t.status !== "completed" && (
          <div className="m-card small">⭐ تقييم {who}: {t.nurse.rating} من 5</div>
        )}

        {reviewing ? (
          <div className="m-card">
            <b>بنراجع حالة المريض</b>
            <p className="small" style={{ margin: "6px 0 0", lineHeight: 1.8 }}>مختص من قريب بيراجع الحالة دلوقتي، والسعر النهائي هيوصلك على واتساب خلال دقايق. مش مطلوب منك أي دفع قبل كده.</p>
          </div>
        ) : (
        <div className="m-card">
          {t.price_note && <div className="small muted" style={{ marginBottom: 6 }}>{t.price_note}</div>}
          {Number(t.discount) > 0 && <div className="price-row"><span>السعر</span><span>{money(t.list_price)}</span></div>}
          {Number(t.discount) > 0 && <div className="price-row" style={{ color: "var(--success)" }}><span>خصم</span><span>-{money(t.discount)}</span></div>}
          <div className="price-row total" style={{ borderTop: 0, marginTop: 0 }}><span>الحساب</span><span>{money(t.total)}</span></div>
          {Number(t.payment?.paid) > 0 && <div className="price-row" style={{ color: "var(--success)" }}><span>اتدفع</span><span>{money(t.payment.paid)}</span></div>}
          {Number(t.payment?.paid) > 0 && Number(t.payment.left) > 0 && <div className="price-row"><span>الباقي</span><span>{money(t.payment.left)}</span></div>}
        </div>
        )}

        {t.payment && !depositFirst && !reviewing && <PaymentCard token={token} code={t.code} p={t.payment} requestStatus={t.status} onDone={load} sessions={Number(t.sessions) || 1} />}

        {!cancelled && <InstallApp name="قريب" why="تتابع طلبك وتطلب الزيارة الجاية بلمسة من شاشة موبايلك." />}

        {!cancelled && t.status !== "completed" && (
          <div className="m-card">
            <b>جهّز قبل ما الممرض يوصل</b>
            <ul className="small" style={{ margin: "8px 0 0", paddingInlineStart: 18, lineHeight: 1.9 }}>
              <li>الروشتة والأدوية أو المحاليل المطلوبة</li>
              <li>مكان نضيف ومنوّر جنب المريض</li>
              <li>حد من الأهل يكون موجود</li>
              <li>لو حالة المريض اتدهورت فجأة، كلم الإسعاف <a href="tel:123"><b>123</b></a></li>
            </ul>
          </div>
        )}

        {t.can_cancel && <CancelBox token={token} quote={t.cancel_quote} isPackage={Number(t.sessions) > 1} onDone={load} />}

        {waLink(wa) && (
          <a className="btn" style={{ width: "100%" }} target="_blank" rel="noreferrer"
             href={waLink(wa, `بخصوص طلب رقم ${t.code}`)!}>محتاج حاجة؟ كلمنا على واتساب</a>
        )}

        {t.can_rate && (
          <div className="m-card stack">
            <b>إيه رأيك في الزيارة؟</b>
            <div className="row" style={{ justifyContent: "center", gap: 6 }} role="radiogroup" aria-label="التقييم">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" aria-label={`${n} نجوم`} onClick={() => setStars(n)}
                  style={{ fontSize: 32, background: "none", border: 0, cursor: "pointer", color: n <= stars ? "#F5A623" : "var(--border)" }}>★</button>
              ))}
            </div>
            <textarea className="textarea" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="اكتب رأيك (اختياري)" />
            <button className="btn btn-primary" disabled={!stars} onClick={rate}>ابعت التقييم</button>
          </div>
        )}
        {t.rated && <div className="alert alert-success">قيّمت الزيارة {t.rated} من 5. شكراً ليك 💚</div>}
        {msg && <div className={"alert alert-" + msg.kind}>{msg.text}</div>}
      </div>
    </div>
  );
}
