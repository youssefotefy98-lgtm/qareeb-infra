"use client";

import "@/app/journey.css";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { dateTime, errorText, money, waLink } from "@/lib/format";
import PaymentCard, { type Payment } from "./PaymentCard";
import RefundPolicy from "./RefundPolicy";
import CancelBox, { type Quote } from "./CancelBox";
import SuppliesCard from "./SuppliesCard";
import CaseCard from "./CaseCard";
import FamilyReports, { type FamilyReport } from "./FamilyReports";
import ChosenProvider from "./ChosenProvider";
import type { SeenProvider } from "@/lib/providers";
import { visitsText, yearsText } from "@/lib/providers";
import InstallApp from "@/components/InstallApp";
import { clock, dayText, endText, shiftNow } from "@/lib/journey";
import { BRAND } from "@/lib/site";

type Track = {
  code: number; status: string; service: string; hours: number; scheduled_at: string; zone: string | null;
  total: number | null; list_price: number | null; discount: number;
  nurse: { name: string; gender: string | null; rating: number | null; category?: string; avatar?: string | null } | null;
  visit_status: string | null; steps: Record<string, string>; can_rate: boolean; rated: number | null;
  payment: Payment;
  package: string | null; sessions: number; every_days: number; unit_price: number | null; sessions_done: number; next_session: string | null;
  can_cancel: boolean; cancel_quote: Quote | null; cancelled_by: string | null; refund_due: number; refunded: number;
  visit_at?: string | null; session_no?: number | null; received_at?: string; nurse_found?: boolean;
  eta_at?: string | null; late?: boolean; door_code?: string | null;
  price_confirmed?: boolean; price_note?: string | null;
  started_at?: string | null; ended_at?: string | null; due_at?: string | null;
  reports?: FamilyReport[]; nurse_out?: boolean;
  provider?: SeenProvider | null; can_choose?: boolean;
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
  const [fee, setFee] = useState<number | null>(null);
  const [google, setGoogle] = useState<string | null>(null);
  useEffect(() => { supabase.rpc("public_contact").then(({ data }: { data: { whatsapp: string | null; review_url?: string | null; trip_fee?: number } | null }) => { setFee(data?.trip_fee ?? null); setWa(data?.whatsapp || null); setGoogle(data?.review_url || null); }); }, [supabase]);

  const load = useCallback(async () => {
    const { data } = await supabase.rpc("public_track", { p_token: token });
    setT((data as Track) || null);
  }, [supabase, token]);

  // faster while the nurse is moving
  const moving = t?.visit_status === "on_the_way" || t?.visit_status === "arrived";
  useEffect(() => {
    load();
    const id = setInterval(load, moving ? 15000 : 30000);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => { clearInterval(id); window.removeEventListener("focus", onFocus); };
  }, [load, moving]);

  if (t === undefined) return <div className="m-shell"><div className="m-body"><div className="m-card empty">بيحمّل...</div></div></div>;
  if (t === null) return <div className="m-shell"><div className="m-body"><div className="m-card empty">اللينك ده مش صحيح.</div></div></div>;

  const female = t.nurse?.gender === "female";
  const who = t.nurse ? `${female ? "الممرضة" : "الممرض"} ${t.nurse.name}` : "الممرض";
  // the price depends on the case: until management sets it, nothing is due and no amount is shown
  const reviewing = t.price_confirmed === false && t.status !== "cancelled";
  const cancelled = t.status === "cancelled";
  // the first payment is what the customer must do now, so it goes first
  const depositFirst = !cancelled && !reviewing && !!t.payment?.required && Number(t.payment.deposit_left) > 0 && t.payment.status !== "waived";

  const hm = (x?: string) => { if (!x) return null; const [h, m] = x.split(":"); return `${Number(h) % 12 || 12}:${m} ${Number(h) < 12 ? "ص" : "م"}`; };
  const pendingPay = !!t.payment?.items?.some((x) => x.status === "pending");
  const vs = t.visit_status || "";
  const inside = vs === "started" || vs === "handed_over";
  const done = t.status === "completed" || vs === "completed";
  const booked = !!t.nurse;
  const f = (a: string, b: string) => (female ? a : b);
  const when = t.visit_at || t.scheduled_at;
  const upfront = Number(t.sessions) > 1 ? "دفع أول أسبوع" : Number(t.payment?.deposit_left) >= Number(t.payment?.left) ? "الدفع" : "دفعة تأكيد الحجز";

  const pv = t.provider && t.provider.state !== "confirmed" ? t.provider : null, pvName = pv?.name.split(" ")[0], pvf = pv?.gender === "female";

  // one sentence for "where are we now", one for "what happens next"
  const [title, sub] =
    cancelled ? ["الطلب اتلغى", ""]
    : done ? ["الزيارة خلصت", `شكراً لثقتك في ${BRAND.ar}`]
    : t.nurse_out ? ["الممرض اعتذر، ونعتذر لك", "بندوّر على بديل دلوقتي وهنبلغك أول ما يتأكد"]
    : inside && t.started_at && t.due_at ? [`${who} مع المريض دلوقتي`, `الشيفت بدأ ${clock(t.started_at)}، وبيخلص ${endText(t.due_at)}`]
    : inside ? [`${who} مع المريض دلوقتي`, t.started_at ? `الزيارة بدأت ${clock(t.started_at)}. التقرير هيظهر هنا أول ما تخلص` : "التقرير هيظهر هنا أول ما الزيارة تخلص"]
    : vs === "arrived" ? [`${who} ${f("وصلت", "وصل")} عند الباب`, "طابق كود الأمان قبل ما تفتح"]
    : vs === "on_the_way" ? [`${who} في الطريق ليك`, t.eta_at ? `المتوقع ${f("توصل", "يوصل")} حوالي ${clock(t.eta_at)}` : `الميعاد ${clock(when)}`]
    : booked ? [`${who} ${f("جاية", "جاي")} لك ${dayText(when)}`, t.eta_at ? `المتوقع ${f("توصل", "يوصل")} حوالي ${clock(t.eta_at)}` : `الساعة ${clock(when)}، وهنبلغك أول ما ${f("تتحرك", "يتحرك")}`]
    : reviewing ? ["بنراجع حالة المريض", "السعر النهائي هيوصلك على واتساب"]
    : depositFirst && pendingPay ? ["بنراجع التحويل", "هنأكدلك أول ما الفلوس توصل"]
    : depositFirst ? [`فاضل ${upfront} ونأكد الحجز`, `المطلوب ${money(t.payment.deposit_left)}`]
    : pv?.state === "accepted" ? [`${pvName} ${pvf ? "وافقت تيجي لك" : "وافق ييجي لك"}`, "بنأكد الحجز وهنبلغك"]
    : pv?.state === "asked" ? [`مستنيين رد ${pvName}`, pv.until ? `${pvf ? "هترد" : "هيرد"} قبل ${clock(pv.until)}` : "هنبلغك أول ما يوصلنا الرد"]
    : t.nurse_found ? ["لقينا ممرض مناسب", "بنأكد معاه وهيوصلك اسمه"]
    : ["بندوّر على أقرب ممرض", "هنبلغك أول ما يتحدد"];
  const phase = done ? 4 : inside || vs === "arrived" ? 3 : vs === "on_the_way" ? 2 : 1;

  const confirming = booked || done;
  const DETAILS: { label: string; done: boolean; at?: string | null }[] = [
    { label: "استلمنا طلبك", done: true, at: t.received_at ? clock(t.received_at) : null },
    { label: reviewing ? "مراجعة الحالة وتحديد السعر" : "السعر النهائي اتحدد", done: !reviewing },
    ...(!reviewing && t.payment?.required && Number(t.payment.deposit_due) > 0 && t.payment.status !== "waived"
      ? [{ label: Number(t.payment.deposit_left) > 0 ? `${upfront} (${money(t.payment.deposit_left)})` : `${upfront} وصل`, done: Number(t.payment.deposit_left) <= 0 }] : []),
    { label: confirming ? `اتأكد: ${who}` : t.nurse_out ? "اختيار ممرض بديل" : t.nurse_found ? "لقينا ممرض، وبنأكد معاه" : "اختيار أقرب ممرض", done: confirming, at: confirming ? hm(t.steps.admin_confirmed) : null },
    { label: "في الطريق ليك", done: !!t.steps.on_the_way || inside || done, at: hm(t.steps.on_the_way) },
    { label: f("وصلت", "وصل"), done: !!t.steps.arrived || inside || done, at: hm(t.steps.arrived) },
    { label: t.due_at ? "الشيفت بدأ" : "الزيارة بدأت", done: inside || done, at: t.started_at ? clock(t.started_at) : hm(t.steps.started) },
    { label: t.due_at ? "الشيفت خلص" : "الزيارة خلصت", done, at: t.ended_at ? clock(t.ended_at) : null },
  ];
  const nowAt = DETAILS.findIndex((d) => !d.done);
  const avatar = t.nurse?.avatar ? supabase.storage.from("avatars").getPublicUrl(t.nurse.avatar).data.publicUrl : null;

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
          <div className="sub">طلب #{t.code} · {t.package || t.service}{Number(t.sessions) > 1 && t.session_no ? ` · جلسة ${t.session_no} من ${t.sessions}` : ""}</div>
          <img src="/logo-mark.svg" alt="" width={40} height={40} style={{ background: "#fff", borderRadius: 12, padding: 4 }} />
        </div>
        <h1 className="j-hero" aria-live="polite">{title}</h1>
        {sub && <div className="j-hero-sub">{sub}</div>}
        {!cancelled && !done && !booked && <div className="sub" style={{ marginTop: 4 }}>الميعاد: {dateTime(t.scheduled_at)}</div>}
        {!cancelled && <div className="j-phases">{["استلمنا الطلب", "التأكيد", "في الطريق", "وصل"].map((p, i) => <span key={p} className={i < phase ? "done" : i === phase ? "now" : ""}>{p}</span>)}</div>}
      </header>
      <div className="m-body">
        {params.get("new") && !cancelled && !booked && !done && (
          <div className="alert alert-success">
            طلبك اتسجل ✓ احفظ اللينك ده عشان تتابع منه.
            <button className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => { navigator.clipboard.writeText(link); setCopied(true); }}>{copied ? "اتنسخ ✓" : "انسخ اللينك"}</button>
          </div>
        )}
        {inside && t.started_at && t.due_at && (() => { const s = shiftNow(t.started_at, t.due_at, 0); return (
          <div className="m-card">
            <div className="row-between"><b>{s.over ? "وقت الشيفت خلص" : `فاضل ${s.left}`}</b><span className="small muted">عدّى {s.done}</span></div>
            <div className="j-bar" role="progressbar" aria-label="وقت الشيفت" aria-valuenow={s.percent} aria-valuemin={0} aria-valuemax={100} style={{ marginBottom: 0 }}><i style={{ width: `${s.percent}%` }} /></div>
          </div>); })()}
        {params.get("card") === "done" && <div className="alert alert-success">✓ الدفع تم، شكراً ليك.</div>}
        {params.get("card") === "failed" && <div className="alert alert-danger">الدفع ماتمش ومفيش حاجة اتخصمت. جرّب تاني أو استخدم كارت تاني.</div>}
        {params.get("card") === "waiting" && Number(t.payment?.left) > 0 && <div className="alert alert-info">لسه مستنيين رد البنك على الدفع. ماتدفعش تاني، وهنبعتلك على واتساب أول ما يتأكد.</div>}
        {!cancelled && !booked && !done && !t.nurse_out && (pv || t.can_choose) && <ChosenProvider token={token} seen={pv} canChoose={!!t.can_choose} sessions={Number(t.sessions) || 1} onDone={load} />}
        <SuppliesCard token={token} />
        <FamilyReports reports={t.reports || []} sessions={Number(t.sessions) || 1} />
        {!cancelled && !done && <CaseCard token={token} filesFailed={params.get("files") === "failed"} />}
        {t.payment && depositFirst && <PaymentCard token={token} code={t.code} p={t.payment} requestStatus={t.status} onDone={load} sessions={Number(t.sessions) || 1} week={Number(t.unit_price || 0) * Math.ceil(7 / Math.max(Number(t.every_days) || 1, 1))} />}
        {depositFirst && <RefundPolicy fee={fee} isPackage={Number(t.sessions) > 1} />}
        {cancelled ? (
          <div className="alert alert-danger">
            {t.cancelled_by === "qareeb" ? "للأسف اضطرينا نلغي الطلب ده، ونعتذر عن ده." : "الطلب ده اتلغى."}
            {Number(t.refund_due) > 0 && (Number(t.refunded) >= Number(t.refund_due)
              ? <div style={{ marginTop: 6 }}>✓ رجّعنالك {money(t.refunded)}.</div>
              : <div style={{ marginTop: 6 }}>هيرجعلك <b>{money(Number(t.refund_due) - Number(t.refunded))}</b> خلال 7 أيام بنفس طريقة الدفع.</div>)}
            <div className="small" style={{ marginTop: 6 }}>لو محتاج حاجة كلمنا.</div>
          </div>
        ) : (
          <>
            {t.nurse_out && !done && <div className="alert alert-warning">تحب تغيّر الميعاد؟ كلمنا على واتساب. ولو عايز تلغي، فمن غير أي رسوم إلغاء.</div>}
            {t.late && vs !== "arrived" && <div className="alert alert-warning">فيه تأخير بسيط ونعتذر عنه. ده الوقت المحدّث، ولو مش مناسبك كلمنا.</div>}
            {t.nurse && !done && (
              <div className="m-card">
                <div className="j-nurse">
                  {avatar ? <img className="av" src={avatar} alt="" /> : <span className="av" aria-hidden>{t.nurse.name.slice(0, 1)}</span>}
                  <div>
                    <b style={{ fontSize: 16 }}>{t.nurse.name}</b>
                    <div className="small muted">{t.nurse.category === "aide" ? f("مساعدة تمريض", "مساعد تمريض") : t.nurse.category === "specialist" ? f("أخصائية تمريض", "أخصائي تمريض") : f("فنية تمريض", "فني تمريض")}{t.nurse.rating ? ` · ⭐ ${t.nurse.rating} من 5` : ""}</div>
                    {t.provider && (t.provider.years !== null || t.provider.visits > 0) && <div className="small">{[t.provider.years !== null && yearsText(t.provider.years), t.provider.visits > 0 && visitsText(t.provider.visits)].filter(Boolean).join(" · ")}</div>}
                    <div className="small" style={{ color: "var(--success)" }}>✓ {BRAND.ar} راجع {f("ورقها", "ورقه")}</div>
                  </div>
                </div>
                {t.door_code && (
                  <div style={{ borderTop: "1px solid var(--border)", marginTop: 12, paddingTop: 12, textAlign: "center" }}>
                    <b>كود الأمان</b>
                    <div className="j-code" aria-label={`كود الأمان ${t.door_code}`}>{t.door_code.split("").map((c, i) => <b key={i}>{c}</b>)}</div>
                    <div className="small muted">قبل ما تفتح، {f("اسأل الممرضة", "اسأل الممرض")} عن الكود. لو مش مطابق ماتفتحش وكلمنا.</div>
                  </div>
                )}
              </div>
            )}
            <details className="m-card j-more" open={!booked && !depositFirst}>
              <summary>خطوات الطلب</summary>
              <ol className="j-list">{DETAILS.map((d, i) => <li key={i} className={d.done ? "done" : i === nowAt ? "now" : ""}>{d.label}{d.done && d.at && <small>{d.at}</small>}</li>)}</ol>
            </details>
          </>
        )}

        {Number(t.sessions) > 1 && !cancelled && (
          <div className="m-card">
            <div className="row-between"><b>الباقة</b><span className="small muted">{t.sessions_done} من {t.sessions} خلصت</span></div>
            <div className="steps" aria-hidden style={{ marginTop: 8 }}>{Array.from({ length: Math.min(Number(t.sessions), 30) }, (_, i) => <span key={i} className={i < Number(t.sessions_done) ? "on" : ""} />)}</div>
            {t.next_session && <div className="small" style={{ marginTop: 8 }}>الجلسة الجاية: {dateTime(t.next_session)}</div>}
          </div>
        )}

        {reviewing ? (
          <div className="m-card">
            <b>السعر لسه بيتحدد</b>
            <p className="small" style={{ margin: "6px 0 0", lineHeight: 1.8 }}>مختص من {BRAND.ar} بيراجع الحالة دلوقتي، والسعر النهائي هيوصلك على واتساب خلال دقايق. مش مطلوب منك أي دفع قبل كده.</p>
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

        {t.payment && !depositFirst && !reviewing && <PaymentCard token={token} code={t.code} p={t.payment} requestStatus={t.status} onDone={load} sessions={Number(t.sessions) || 1} week={Number(t.unit_price || 0) * Math.ceil(7 / Math.max(Number(t.every_days) || 1, 1))} />}

        {!cancelled && <InstallApp name={BRAND.ar} why="تتابع طلبك وتطلب الزيارة الجاية بلمسة من شاشة موبايلك." />}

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

        {!cancelled && !done && !reviewing && !depositFirst && <RefundPolicy fee={fee} isPackage={Number(t.sessions) > 1} />}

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
        {t.rated && google && (
          <div className="m-card stack">
            <b>تكتب رأيك على جوجل كمان؟</b>
            <div className="small muted">رأيك الحقيقي، حلو أو وحش، بيساعد عيلة تانية تختار.</div>
            <a className="btn" href={google} target="_blank" rel="noreferrer">اكتب رأيك على جوجل</a>
          </div>
        )}
        {msg && <div className={"alert alert-" + msg.kind}>{msg.text}</div>}
      </div>
    </div>
  );
}
