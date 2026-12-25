import { GUARANTEE } from "@/lib/marketing";
import { BRAND } from "@/lib/site";

/** The written guarantee, the same words everywhere */
export default function Guarantee() {
  return (
    <div className="st-guar" id="guarantee">
      <h2>ضمان {BRAND.ar}</h2>
      <ul>{GUARANTEE.map((x) => <li key={x.t}><b>{x.t}</b><p>{x.d}</p></li>)}</ul>
    </div>
  );
}
