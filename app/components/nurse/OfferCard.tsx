"use client";

import "@/app/journey.css";
import { useState } from "react";
import Link from "@/components/LangLink";
import { count } from "@/lib/packages";
import { durationText, money } from "@/lib/format";
import { clock, dayText, inText, personText } from "@/lib/journey";
import { useT } from "@/components/I18n";
import { OfferCase } from "./PatientCase";

export type Offer = {
  offer_id: string; status: "sent" | "accepted"; request_code: number; service: string; service_kind: string; hours: number;
  scheduled_at: string; zone: string | null; amount: number; note: string | null; urgent: boolean; sent_at: string; expires_at: string | null;
  sessions?: number; every_days?: number; package?: string | null;
  district?: string | null; distance_km?: number | null; age?: number | null; gender?: string | null; diagnosis?: string | null;
  price_confirmed?: boolean; deposit_ok?: boolean;
};

const REASONS = [
  { k: "day", label: "" },
  { k: "far", label: "المكان بعيد" },
  { k: "pay", label: "المبلغ قليل" },
  { k: "skill", label: "الخدمة دي مش بعملها" },
  { k: "other", label: "سبب تاني" },
];

/** A new request: everything needed to say yes or no, without the name or the address */
export function OfferCard({ o, chosen, female, busy, onReply }: { o: Offer; chosen?: boolean; female: boolean; busy: boolean; onReply: (yes: boolean, reason?: string) => void }) {
  const { t, all } = useT();
  const [sure, setSure] = useState(false);
  const many = Number(o.sessions) > 1, quick = o.service_kind === "quick";
  const left = o.expires_at ? (new Date(o.expires_at).getTime() - Date.now()) / 60000 : null;
  const total = o.expires_at ? (new Date(o.expires_at).getTime() - new Date(o.sent_at).getTime()) / 60000 : 1;
  const low = left !== null && left <= 10;
  const until = inText(o.scheduled_at);
  return (
    <div className="m-card j-focus">
      <div className="row-between">
        <span className="small muted">{t("طلب #{request_code}", { request_code: o.request_code })}</span>
        <span className="row" style={{ gap: 6 }}>
          {many && <span className="chip chip-brand">{quick ? count(Number(o.sessions), t("جلسة"), t("جلسات")) : count(Number(o.sessions), t("يوم"), t("أيام"))}</span>}
          {o.urgent && <span className="chip chip-danger">{t("عاجل")}</span>}
        </span>
      </div>
      {chosen && <div className="alert alert-success" style={{ margin: "10px 0" }}><b>{t("⭐ العميل اختارك بالاسم")}</b><div className="small">{female ? t("شاف ملفك من ضمن المتاحين واختارك إنتي.") : t("شاف ملفك من ضمن المتاحين واختارك إنت.")}</div></div>}
      <h2 style={{ fontSize: 20, marginTop: 4 }}>{t(o.package) || t(o.service)}</h2>
      <div className="j-when">{t("{x}{scheduled_at} الساعة {scheduled_at2}", { x: many ? t("أول يوم: ") : "", scheduled_at: dayText(o.scheduled_at), scheduled_at2: clock(o.scheduled_at) })}{until && <span className="small muted" style={{ fontWeight: 400 }}> · {until}</span>}</div>
      <div className="j-facts">
        <div className="pay"><span>{many ? t("مبلغك للباقة كلها") : t("مبلغك")}</span><b>{money(o.amount)}</b></div>
        <div><span>{t("المكان")}</span><b>{t(o.district) || t(o.zone) || "—"}</b>{o.distance_km != null && <span>{t("حوالي {distance_km} كم من بيتك", { distance_km: Number(o.distance_km) })}</span>}</div>
        {(o.age || o.gender) && <div className={o.diagnosis || o.hours > 1 ? "" : "wide"}><span>{t("المريض")}</span><b>{personText(o.age ?? null, o.gender ?? null)}</b></div>}
        {o.hours > 1 && <div className={o.age || o.gender ? "" : "wide"}><span>{t("المدة")}</span><b>{t("{hours} ساعة", { hours: Number(o.hours) })}</b></div>}
        {o.diagnosis && <div className={o.hours > 1 || !(o.age || o.gender) ? "wide" : ""}><span>{t("التشخيص")}</span><b>{o.diagnosis}</b></div>}
        <OfferCase offerId={o.offer_id} />
        {many && <div className="wide"><span>{t("الجدول")}</span><b>{t("{x} بنفس الميعاد، {x2} لكل {x3}", { x: Number(o.every_days) > 1 ? t("يوم بعد يوم") : t("كل يوم"), x2: money(Number(o.amount) / Number(o.sessions)), x3: quick ? t("جلسة") : t("يوم") })}</b></div>}
        {o.note && <div className="wide"><span>{t("ملاحظة الإدارة")}</span><b>{o.note}</b></div>}
      </div>
      {left !== null && (
        <div className={"j-timer" + (low ? " low" : "")}>
          <div className="txt"><span>{t("{x} قبل الساعة {x2}", { x: female ? t("ردي") : t("رد"), x2: clock(o.expires_at!) })}</span><b>{left < 1 ? t("أقل من دقيقة") : t("باقي {left}", { left: durationText(left) })}</b></div>
          <div className="bar"><i style={{ width: `${Math.max(3, Math.min(100, (left / total) * 100))}%` }} /></div>
        </div>
      )}
      {sure ? (
        <div style={{ marginTop: 14 }}>
          <b>{t("إيه السبب؟")}</b>
          <div className="small muted">{t("الطلب هيروح لحد تاني ومش هيرجعلك.")}</div>
          <div className="j-opts" style={{ marginTop: 8 }}>
            {all(REASONS).map((r) => (
              <button key={r.k} className="btn" disabled={busy} onClick={() => onReply(false, r.k)}>
                <span>{r.k === "day" ? (female ? t("مش فاضية") : t("مش فاضي")) + ` ${dayText(o.scheduled_at)}` : r.label}{r.k === "day" && <small className="muted" style={{ display: "block" }}>{t("هنشيل اليوم ده من إتاحتك")}</small>}</span>
              </button>
            ))}
            <button className="btn btn-ghost" style={{ justifyContent: "center" }} disabled={busy} onClick={() => setSure(false)}>{t("رجوع")}</button>
          </div>
        </div>
      ) : (
        <>
          <button className="btn btn-primary m-btn-main" disabled={busy} onClick={() => onReply(true)}>{busy ? "..." : t("{x}، أقدر أروح", { x: female ? t("متاحة") : t("متاح") })}</button>
          <button className="btn btn-ghost btn-block" disabled={busy} onClick={() => setSure(true)}>{female ? t("مش متاحة") : t("مش متاح")}</button>
        </>
      )}
      <div className="j-note">
        {t("{x}الاسم والعنوان بيظهروا بعد ما الإدارة تأكد.{x2}", { x: o.price_confirmed === false && t("المبلغ ممكن يزيد بعد مراجعة الحالة، ومش هيقل. "), x2: many ? t(" الموافقة على الباقة كلها، ولو حصل ظرف في يوم بلّغ الإدارة بدري.") : "" })}{" "}<Link href="/nurse/account#rules">{t("قواعد الرجوع بعد التأكيد")}</Link>
      </div>
    </div>
  );
}

/** Accepted: which step everyone is waiting for */
export function WaitingCard({ o, female, busy, onWithdraw }: { o: Offer; female: boolean; busy: boolean; onWithdraw: () => void }) {
  const { t } = useT();
  const [sure, setSure] = useState(false);
  const at = !o.price_confirmed ? 1 : !o.deposit_ok ? 2 : 3;
  const steps = [
    { t: female ? t("وافقتي على الطلب") : t("وافقت على الطلب") },
    { t: t("الإدارة تحدد السعر النهائي"), now: t("بتراجع حالة المريض دلوقتي") },
    { t: t("العميل يأكّد الحجز"), now: t("مستنيين تأكيد العميل") },
    { t: t("الإدارة تأكد عليك"), now: t("كله جاهز، فاضل التأكيد") },
    { t: t("العنوان يظهرلك وتتحرك") },
  ];
  return (
    <div className="m-card">
      <div className="row-between"><b>{t(o.package) || t(o.service)}</b><span className="small muted">{t("طلب #{request_code}", { request_code: o.request_code })}</span></div>
      <div className="small muted">{dayText(o.scheduled_at)} {clock(o.scheduled_at)} · {t(o.district) || t(o.zone)} · {money(o.amount)}</div>
      <div className="alert alert-warning" style={{ marginTop: 10 }}><b>{female ? t("ماتتحركيش لسه.") : t("ماتتحركش لسه.")}</b>{" "}{t("هيوصلك إشعار أول ما الإدارة تأكد.")}</div>
      <ol className="j-list">
        {steps.map((s, i) => <li key={s.t} className={i < at ? "done" : i === at ? "now" : ""}>{s.t}{i === at && s.now && <small>{s.now}</small>}</li>)}
      </ol>
      {sure ? (
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn btn-danger btn-sm" disabled={busy} onClick={onWithdraw}>{busy ? "..." : t("أيوه، اعتذر عن الطلب")}</button>
          <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setSure(false)}>{t("رجوع")}</button>
        </div>
      ) : (
        <button className="btn btn-ghost btn-sm" style={{ marginTop: 10 }} disabled={busy} onClick={() => setSure(true)}>{t("حصل ظرف ومش هقدر أروح")}</button>
      )}
      <div className="small muted" style={{ marginTop: 6 }}>{t("لحد ما الإدارة تأكد عليك {x} من غير ما حاجة تتحسب.", { x: female ? t("تقدري تعتذري") : t("تقدر تعتذر") })}</div>
    </div>
  );
}
