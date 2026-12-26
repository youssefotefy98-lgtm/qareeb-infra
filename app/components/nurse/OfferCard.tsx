"use client";

import "@/app/journey.css";
import { useState } from "react";
import Link from "next/link";
import { count } from "@/lib/packages";
import { durationText, money } from "@/lib/format";
import { clock, dayText, inText, personText } from "@/lib/journey";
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
  const [sure, setSure] = useState(false);
  const many = Number(o.sessions) > 1, quick = o.service_kind === "quick";
  const left = o.expires_at ? (new Date(o.expires_at).getTime() - Date.now()) / 60000 : null;
  const all = o.expires_at ? (new Date(o.expires_at).getTime() - new Date(o.sent_at).getTime()) / 60000 : 1;
  const low = left !== null && left <= 10;
  const until = inText(o.scheduled_at);
  return (
    <div className="m-card j-focus">
      <div className="row-between">
        <span className="small muted">طلب #{o.request_code}</span>
        <span className="row" style={{ gap: 6 }}>
          {many && <span className="chip chip-brand">{quick ? count(Number(o.sessions), "جلسة", "جلسات") : count(Number(o.sessions), "يوم", "أيام")}</span>}
          {o.urgent && <span className="chip chip-danger">عاجل</span>}
        </span>
      </div>
      {chosen && <div className="alert alert-success" style={{ margin: "10px 0" }}><b>⭐ العميل اختارك بالاسم</b><div className="small">شاف ملفك من ضمن المتاحين واختارك إنت{female ? "ي" : ""}.</div></div>}
      <h2 style={{ fontSize: 20, marginTop: 4 }}>{o.package || o.service}</h2>
      <div className="j-when">{many ? "أول يوم: " : ""}{dayText(o.scheduled_at)} الساعة {clock(o.scheduled_at)}{until && <span className="small muted" style={{ fontWeight: 400 }}> · {until}</span>}</div>
      <div className="j-facts">
        <div className="pay"><span>{many ? "مبلغك للباقة كلها" : "مبلغك"}</span><b>{money(o.amount)}</b></div>
        <div><span>المكان</span><b>{o.district || o.zone || "—"}</b>{o.distance_km != null && <span>حوالي {Number(o.distance_km)} كم من بيتك</span>}</div>
        {(o.age || o.gender) && <div className={o.diagnosis || o.hours > 1 ? "" : "wide"}><span>المريض</span><b>{personText(o.age ?? null, o.gender ?? null)}</b></div>}
        {o.hours > 1 && <div className={o.age || o.gender ? "" : "wide"}><span>المدة</span><b>{Number(o.hours)} ساعة</b></div>}
        {o.diagnosis && <div className={o.hours > 1 || !(o.age || o.gender) ? "wide" : ""}><span>التشخيص</span><b>{o.diagnosis}</b></div>}
        <OfferCase offerId={o.offer_id} />
        {many && <div className="wide"><span>الجدول</span><b>{Number(o.every_days) > 1 ? "يوم بعد يوم" : "كل يوم"} بنفس الميعاد، {money(Number(o.amount) / Number(o.sessions))} لكل {quick ? "جلسة" : "يوم"}</b></div>}
        {o.note && <div className="wide"><span>ملاحظة الإدارة</span><b>{o.note}</b></div>}
      </div>
      {left !== null && (
        <div className={"j-timer" + (low ? " low" : "")}>
          <div className="txt"><span>{female ? "ردي" : "رد"} قبل الساعة {clock(o.expires_at!)}</span><b>{left < 1 ? "أقل من دقيقة" : `باقي ${durationText(left)}`}</b></div>
          <div className="bar"><i style={{ width: `${Math.max(3, Math.min(100, (left / all) * 100))}%` }} /></div>
        </div>
      )}
      {sure ? (
        <div style={{ marginTop: 14 }}>
          <b>إيه السبب؟</b>
          <div className="small muted">الطلب هيروح لحد تاني ومش هيرجعلك.</div>
          <div className="j-opts" style={{ marginTop: 8 }}>
            {REASONS.map((r) => (
              <button key={r.k} className="btn" disabled={busy} onClick={() => onReply(false, r.k)}>
                <span>{r.k === "day" ? (female ? "مش فاضية" : "مش فاضي") + ` ${dayText(o.scheduled_at)}` : r.label}{r.k === "day" && <small className="muted" style={{ display: "block" }}>هنشيل اليوم ده من إتاحتك</small>}</span>
              </button>
            ))}
            <button className="btn btn-ghost" style={{ justifyContent: "center" }} disabled={busy} onClick={() => setSure(false)}>رجوع</button>
          </div>
        </div>
      ) : (
        <>
          <button className="btn btn-primary m-btn-main" disabled={busy} onClick={() => onReply(true)}>{busy ? "..." : `${female ? "متاحة" : "متاح"}، أقدر أروح`}</button>
          <button className="btn btn-ghost btn-block" disabled={busy} onClick={() => setSure(true)}>{female ? "مش متاحة" : "مش متاح"}</button>
        </>
      )}
      <div className="j-note">
        {o.price_confirmed === false && "المبلغ ممكن يزيد بعد مراجعة الحالة، ومش هيقل. "}
        الاسم والعنوان بيظهروا بعد ما الإدارة تأكد.{many ? " الموافقة على الباقة كلها، ولو حصل ظرف في يوم بلّغ الإدارة بدري." : ""} <Link href="/nurse/account#rules">قواعد الرجوع بعد التأكيد</Link>
      </div>
    </div>
  );
}

/** Accepted: which step everyone is waiting for */
export function WaitingCard({ o, female, busy, onWithdraw }: { o: Offer; female: boolean; busy: boolean; onWithdraw: () => void }) {
  const [sure, setSure] = useState(false);
  const at = !o.price_confirmed ? 1 : !o.deposit_ok ? 2 : 3;
  const steps = [
    { t: female ? "وافقتي على الطلب" : "وافقت على الطلب" },
    { t: "الإدارة تحدد السعر النهائي", now: "بتراجع حالة المريض دلوقتي" },
    { t: "العميل يأكّد الحجز", now: "مستنيين تأكيد العميل" },
    { t: "الإدارة تأكد عليك", now: "كله جاهز، فاضل التأكيد" },
    { t: "العنوان يظهرلك وتتحرك" },
  ];
  return (
    <div className="m-card">
      <div className="row-between"><b>{o.package || o.service}</b><span className="small muted">طلب #{o.request_code}</span></div>
      <div className="small muted">{dayText(o.scheduled_at)} {clock(o.scheduled_at)} · {o.district || o.zone} · {money(o.amount)}</div>
      <div className="alert alert-warning" style={{ marginTop: 10 }}><b>{female ? "ماتتحركيش لسه." : "ماتتحركش لسه."}</b> هيوصلك إشعار أول ما الإدارة تأكد.</div>
      <ol className="j-list">
        {steps.map((s, i) => <li key={s.t} className={i < at ? "done" : i === at ? "now" : ""}>{s.t}{i === at && s.now && <small>{s.now}</small>}</li>)}
      </ol>
      {sure ? (
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn btn-danger btn-sm" disabled={busy} onClick={onWithdraw}>{busy ? "..." : "أيوه، اعتذر عن الطلب"}</button>
          <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setSure(false)}>رجوع</button>
        </div>
      ) : (
        <button className="btn btn-ghost btn-sm" style={{ marginTop: 10 }} disabled={busy} onClick={() => setSure(true)}>حصل ظرف ومش هقدر أروح</button>
      )}
      <div className="small muted" style={{ marginTop: 6 }}>لحد ما الإدارة تأكد عليك {female ? "تقدري تعتذري" : "تقدر تعتذر"} من غير ما حاجة تتحسب.</div>
    </div>
  );
}
