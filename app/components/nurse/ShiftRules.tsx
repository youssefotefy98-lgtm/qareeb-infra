"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { clock, dayText } from "@/lib/journey";
import { useT } from "@/components/I18n";
import { tr } from "@/lib/i18n";

export type Policy = { window_days: number; late_hours: number; early_points: number; late_points: number; late_pause_days: number;
  no_show_points: number; second_pause_days: number; deduct_percent: number };
const pts = (n: number) => tr("ناقص {n} {x}", { n, x: n <= 10 ? tr("نقط") : tr("نقطة") });
const days = (n: number) => (n === 7 ? tr("أسبوع") : tr("{n} أيام", { n }));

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
  return at.getTime() > Date.now() ? tr("{x} الساعة {x2}", { x: dayText(at.toISOString()), x2: clock(at.toISOString()) }) : null;
}

/** What going back on this shift costs right now, shown before it is sent */
export function OutCost({ startsAt, rules }: { startsAt: string; rules: { policy: Policy; deducts: boolean } | null }) {
  const { t } = useT();
  if (!rules) return null;
  const p = rules.policy, late = lastCall(startsAt, p).getTime() <= Date.now();
  return (
    <div className="alert alert-warning small">
      {t("الأسرة هتتبلغ على طول. {x}لو الإدارة شافت إنه من غير عذر: {x2}{x3}{x4}. المرض والحادثة وحالة الوفاة بإثبات مش بيتحسبوا.", { x: late ? t("باقي أقل من {late_hours} ساعة على الميعاد. ", { late_hours: p.late_hours }) : "", x2: pts(late ? p.late_points : p.early_points), x3: late ? t("، والطلبات الجديدة تقف {late_pause_days} على الأقل", { late_pause_days: days(p.late_pause_days) }) : "", x4: rules.deducts ? t("، وخصم {deduct_percent}% من مبلغ الشيفت", { deduct_percent: p.deduct_percent }) : "" })}
    </div>
  );
}

/** The rules in full: when going back is fine, when it is a problem, and how long before she must say so */
export default function ShiftRules({ rules, female }: { rules: { policy: Policy; deducts: boolean } | null; female: boolean }) {
  const { t } = useT();
  if (!rules) return null;
  const p = rules.policy, g = (f: string, m: string) => (female ? f : m);
  const rows: [string, string][] = [
    [t("قبل ما الإدارة تأكد عليك"), t("{x} براحتك، مفيش حاجة بتتحسب.", { x: g(t("اعتذري"), t("اعتذر")) })],
    [t("عندك عذر بإثبات"), t("مرض أو حادثة أو حالة وفاة: مفيش حاجة بتتحسب في أي وقت.")],
    [t("بعد التأكيد، وقبل الميعاد بأكتر من {late_hours} ساعة", { late_hours: p.late_hours }), t("{early_points}، من غير إيقاف.", { early_points: pts(p.early_points) })],
    [t("قبل الميعاد بأقل من {late_hours} ساعة", { late_hours: p.late_hours }), t("{late_points}، والطلبات الجديدة تقف {late_pause_days}.", { late_points: pts(p.late_points), late_pause_days: days(p.late_pause_days) })],
    [g(t("ماروحتيش من غير ما تبلّغي"), t("ماروحتش من غير ما تبلّغ")), t("{no_show_points}، والطلبات الجديدة تقف لحد ما الإدارة تكلمك.", { no_show_points: pts(p.no_show_points) })],
    [t("اتكررت خلال {window_days} يوم", { window_days: p.window_days }), t("تاني مرة: الطلبات تقف {second_pause_days}. تالت مرة: تقف لحد ما الإدارة تقرر.", { second_pause_days: days(p.second_pause_days) })],
  ];
  return (
    <div className="stack" style={{ gap: 0 }}>
      <div><b>{t("لازم {x} قبل الميعاد بـ {late_hours} ساعة على الأقل.", { x: g(t("تبلّغي"), t("تبلّغ")), late_hours: p.late_hours })}</b></div>
      {rows.map(([when, what]) => (
        <div key={when} className="small" style={{ padding: "8px 0", borderBottom: "1px solid var(--border)" }}><b>{when}</b><div className="muted">{what}</div></div>
      ))}
      <div className="small muted" style={{ paddingTop: 8 }}>
        {t("{x}الإدارة بتراجع السبب قبل ما تحسب أي حاجة.", { x: rules.deducts ? t("أي رجوع من غير عذر بعد التأكيد عليه كمان خصم {deduct_percent}% من مبلغ الشيفت، حسب البند اللي {x} عليه. ", { deduct_percent: p.deduct_percent, x: g(t("وافقتي"), t("وافقت")) }) : "" })}
      </div>
    </div>
  );
}
