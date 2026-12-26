import Icon from "@/components/customer/Icon";
import { getT } from "@/lib/i18n-server";

const ROWS = [
  { t: "استلمنا طلبك", on: true }, { t: "السعر النهائي اتحدد", on: true }, { t: "الممرضة منى هي اللي جاية", on: true },
  { t: "في الطريق ليك", on: true, now: true }, { t: "وصلت", on: false }, { t: "الزيارة خلصت", on: false },
];

/** Drawing of the real tracking page (/t/[token]) with made-up data, labelled as an example */
export default async function PhoneDemo() {
  const { t, all } = await getT();
  return (
    <figure className="ph" aria-label={t("مثال لصفحة متابعة الطلب")}>
      <div className="ph-body">
        <div className="ph-head"><small>{t("متابعة الطلب")}</small><b>{t("غيار جروح")}</b><small>{t("النهارده، 6:00 مساءً · مدينة نصر")}</small></div>
        <ol>{all(ROWS).map((r) => <li key={r.t} className={(r.on ? "on" : "") + (r.now ? " now" : "")}><i>{r.on && <Icon name="check" size={13} />}</i>{r.t}</li>)}</ol>
      </div>
      <div className="ph-report"><span className="st-ic"><Icon name="report" size={20} /></span><div><b>{t("وبعد الزيارة، تقرير مكتوب")}</b><small>{t("القياسات، والعلاج، والملاحظات")}</small></div></div>
      <figcaption>{t("مثال توضيحي لصفحة المتابعة")}</figcaption>
    </figure>
  );
}
