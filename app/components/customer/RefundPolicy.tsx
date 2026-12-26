"use client";

import { money } from "@/lib/format";
import { useT } from "@/components/I18n";

/** What comes back when a booking is cancelled. The same rules refund_quote applies */
export default function RefundPolicy({ fee, isPackage = false, open = false }: { fee: number | null; isPackage?: boolean; open?: boolean }) {
  const { t } = useT();
  return (
    <details className="m-card j-more" open={open}>
      <summary>{t("لو لغيت، فلوسك بترجع إزاي؟")}</summary>
      <ul className="small" style={{ margin: "8px 0 0", paddingInlineStart: 18, lineHeight: 1.9 }}>
        <li><b>{t("قبل ما الممرض يتحرك:")}</b> {isPackage ? t("كل المدفوع بيرجع، ماعدا الجلسات اللي اتنفذت.") : t("كل اللي دفعته بيرجع.")}</li>
        <li><b>{t("بعد ما يتحرك:")}</b>{" "}{t("بتتخصم رسوم المشوار{x} والباقي بيرجع.{x2}", { x: fee ? ` (${money(fee)})` : "", x2: !fee && t(" قيمتها مكتوبة في لينك المتابعة قبل ما تدفع.") })}</li>
        <li><b>{t("لو الإلغاء مننا أو مالقيناش ممرض:")}</b> {isPackage ? t("بيرجع كل المدفوع عن الجلسات اللي ماتنفذتش.") : t("كل اللي دفعته بيرجع.")}</li>
        {isPackage && <li><b>{t("لو وقفت الباقة بعد 14 يوم من الحجز:")}</b>{" "}{t("الجلسات اللي اتنفذت بتتحسب بسعر الجلسة العادي، والباقي بيرجع.")}</li>}
        <li>{t("الفلوس بترجع خلال 7 أيام بنفس طريقة الدفع.")}</li>
      </ul>
    </details>
  );
}
