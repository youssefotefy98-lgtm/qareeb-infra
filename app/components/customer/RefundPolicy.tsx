import { money } from "@/lib/format";

/** What comes back when a booking is cancelled. The same rules refund_quote applies */
export default function RefundPolicy({ fee, isPackage = false, open = false }: { fee: number | null; isPackage?: boolean; open?: boolean }) {
  return (
    <details className="m-card j-more" open={open}>
      <summary>لو لغيت، فلوسك بترجع إزاي؟</summary>
      <ul className="small" style={{ margin: "8px 0 0", paddingInlineStart: 18, lineHeight: 1.9 }}>
        <li><b>قبل ما الممرض يتحرك:</b> {isPackage ? "كل المدفوع بيرجع، ماعدا الجلسات اللي اتنفذت." : "كل اللي دفعته بيرجع."}</li>
        <li><b>بعد ما يتحرك:</b> بتتخصم رسوم المشوار{fee ? ` (${money(fee)})` : ""} والباقي بيرجع.{!fee && " قيمتها مكتوبة في لينك المتابعة قبل ما تدفع."}</li>
        <li><b>لو الإلغاء مننا أو مالقيناش ممرض:</b> {isPackage ? "بيرجع كل المدفوع عن الجلسات اللي ماتنفذتش." : "كل اللي دفعته بيرجع."}</li>
        {isPackage && <li><b>لو وقفت الباقة بعد 14 يوم من الحجز:</b> الجلسات اللي اتنفذت بتتحسب بسعر الجلسة العادي، والباقي بيرجع.</li>}
        <li>الفلوس بترجع خلال 7 أيام بنفس طريقة الدفع.</li>
      </ul>
    </details>
  );
}
