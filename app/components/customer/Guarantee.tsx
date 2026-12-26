import { GUARANTEE } from "@/lib/marketing";
import { BRAND } from "@/lib/site";
import { getT } from "@/lib/i18n-server";

/** The written guarantee, the same words everywhere */
export default async function Guarantee() {
  const { t, all } = await getT();
  return (
    <div className="st-guar" id="guarantee">
      <h2>{t("ضمان {brand}")}</h2>
      <ul>{all(GUARANTEE).map((x) => <li key={x.t}><b>{x.t}</b><p>{x.d}</p></li>)}</ul>
    </div>
  );
}
