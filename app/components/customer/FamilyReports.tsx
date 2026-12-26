"use client";

import ReportBody from "@/components/ReportBody";
import VitalsChart from "@/components/VitalsChart";
import { CONDITION, CONDITION_CHIP, type Vitals } from "@/lib/report";
import { clock, dayText, workedText } from "@/lib/journey";
import { useT } from "@/components/I18n";

export type FamilyReport = {
  session_no: number | null; at: string; started_at?: string | null; ended_at?: string | null; nurse: string | null; condition: string; vitals: Vitals | null; medications: string[]; notes: string | null;
};

/** The last visit's report in full, and the earlier sessions of a package folded under it */
export default function FamilyReports({ reports, sessions }: { reports: FamilyReport[]; sessions: number }) {
  const { t } = useT();
  if (!reports.length) return null;
  const [last, ...past] = reports;
  const when = (r: FamilyReport) => [sessions > 1 && r.session_no ? t("جلسة {session_no}", { session_no: r.session_no }) : null, r.started_at && r.ended_at ? `${dayText(r.at)} ${workedText(r.started_at, r.ended_at)}` : `${dayText(r.at)} ${clock(r.at)}`, r.nurse].filter(Boolean).join(" · ");
  const chip = (r: FamilyReport) => <span className={"chip " + (CONDITION_CHIP[r.condition] || "")}>{t("الحالة {x}", { x: t(CONDITION[r.condition] || r.condition) })}</span>;
  return (
    <>
    <section className="m-card" aria-label={t("تقرير الزيارة")}>
      <div className="row-between"><b style={{ fontSize: 17 }}>{t("تقرير الزيارة")}</b>{chip(last)}</div>
      <div className="small muted">{when(last)}</div>
      {last.condition === "urgent" && <div className="alert alert-danger" style={{ marginTop: 10 }}>{t("فريق {brand} عنده خبر بالحالة. لو فيه خطر على المريض، كلّم الإسعاف")}{" "}<a href="tel:123"><b>123</b></a>{" "}{t("على طول.")}</div>}
      {last.condition === "needs_follow_up" && <div className="alert alert-warning" style={{ marginTop: 10 }}>{t("الحالة محتاجة متابعة. الأفضل تعرض التقرير على الطبيب المعالج.")}</div>}
      <ReportBody vitals={last.vitals} medications={last.medications} notes={last.notes} />
      <div className="small muted" style={{ marginTop: 12 }}>{t("ده تقرير تمريض، مش تشخيص. وأي حد معاه لينك الصفحة هيشوفه، فابعته للي تثق فيهم بس.")}</div>
      {past.length > 0 && (
        <details className="j-more" style={{ marginTop: 14 }}>
          <summary>{t("تقارير الجلسات اللي فاتت ({length})", { length: past.length })}</summary>
          {past.map((r) => (
            <div key={r.at} className="item">
              <div className="row-between"><span className="small muted">{when(r)}</span>{chip(r)}</div>
              <ReportBody vitals={r.vitals} medications={r.medications} notes={r.notes} />
            </div>
          ))}
        </details>
      )}
    </section>
    <VitalsChart readings={reports} title={t("متابعة القياسات")} sub={t("من زيارات الباقة دي. ممكن توريها للطبيب المعالج.")} />
    </>
  );
}
