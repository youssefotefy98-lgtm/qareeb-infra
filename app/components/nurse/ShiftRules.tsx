"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { clock, dayText } from "@/lib/journey";

export type Policy = { window_days: number; late_hours: number; early_points: number; late_points: number; late_pause_days: number;
  no_show_points: number; second_pause_days: number; deduct_percent: number };
const pts = (n: number) => `ناقص ${n} ${n <= 10 ? "نقط" : "نقطة"}`;
const days = (n: number) => (n === 7 ? "أسبوع" : `${n} أيام`);

/** The policy as it is set now, and whether the deduction applies to this nurse */
export function usePolicy() {
  const [p, setP] = useState<{ policy: Policy; deducts: boolean } | null>(null);
  useEffect(() => {
    supabaseBrowser().rpc("my_standing").then(({ data }: { data: { policy: Policy; terms_at: string | null } | null }) => { if (data?.policy) setP({ policy: data.policy, deducts: !!data.terms_at }); });
  }, []);
  return p;
}

const lastCall = (startsAt: string, p: Policy) => new Date(new Date(startsAt).getTime() - p.late_hours * 3600000);

/** By when she must say she cannot come; null once that has passed */
export function lastCallText(startsAt: string, p: Policy) {
  const at = lastCall(startsAt, p);
  return at.getTime() > Date.now() ? `${dayText(at.toISOString())} الساعة ${clock(at.toISOString())}` : null;
}

/** What going back on this shift costs right now, shown before it is sent */
export function OutCost({ startsAt, rules }: { startsAt: string; rules: { policy: Policy; deducts: boolean } | null }) {
  if (!rules) return null;
  const p = rules.policy, late = lastCall(startsAt, p).getTime() <= Date.now();
  return (
    <div className="alert alert-warning small">
      الأسرة هتتبلغ على طول. {late ? `باقي أقل من ${p.late_hours} ساعة على الميعاد. ` : ""}لو الإدارة شافت إنه من غير عذر: {pts(late ? p.late_points : p.early_points)}{late ? `، والطلبات الجديدة تقف ${days(p.late_pause_days)} على الأقل` : ""}{rules.deducts ? `، وخصم ${p.deduct_percent}% من مبلغ الشيفت` : ""}. المرض والحادثة وحالة الوفاة بإثبات مش بيتحسبوا.
    </div>
  );
}

/** The rules in full: when going back is fine, when it is a problem, and how long before she must say so */
export default function ShiftRules({ rules, female }: { rules: { policy: Policy; deducts: boolean } | null; female: boolean }) {
  if (!rules) return null;
  const p = rules.policy, g = (f: string, m: string) => (female ? f : m);
  const rows: [string, string][] = [
    ["قبل ما الإدارة تأكد عليك", `${g("اعتذري", "اعتذر")} براحتك، مفيش حاجة بتتحسب.`],
    ["عندك عذر بإثبات", "مرض أو حادثة أو حالة وفاة: مفيش حاجة بتتحسب في أي وقت."],
    [`بعد التأكيد، وقبل الميعاد بأكتر من ${p.late_hours} ساعة`, `${pts(p.early_points)}، من غير إيقاف.`],
    [`قبل الميعاد بأقل من ${p.late_hours} ساعة`, `${pts(p.late_points)}، والطلبات الجديدة تقف ${days(p.late_pause_days)}.`],
    [g("ماروحتيش من غير ما تبلّغي", "ماروحتش من غير ما تبلّغ"), `${pts(p.no_show_points)}، والطلبات الجديدة تقف لحد ما الإدارة تكلمك.`],
    [`اتكررت خلال ${p.window_days} يوم`, `تاني مرة: الطلبات تقف ${days(p.second_pause_days)}. تالت مرة: تقف لحد ما الإدارة تقرر.`],
  ];
  return (
    <div className="stack" style={{ gap: 0 }}>
      <div><b>لازم {g("تبلّغي", "تبلّغ")} قبل الميعاد بـ {p.late_hours} ساعة على الأقل.</b></div>
      {rows.map(([when, what]) => (
        <div key={when} className="small" style={{ padding: "8px 0", borderBottom: "1px solid var(--border)" }}><b>{when}</b><div className="muted">{what}</div></div>
      ))}
      <div className="small muted" style={{ paddingTop: 8 }}>
        {rules.deducts ? `أي رجوع من غير عذر بعد التأكيد عليه كمان خصم ${p.deduct_percent}% من مبلغ الشيفت، حسب البند اللي ${g("وافقتي", "وافقت")} عليه. ` : ""}الإدارة بتراجع السبب قبل ما تحسب أي حاجة.
      </div>
    </div>
  );
}
