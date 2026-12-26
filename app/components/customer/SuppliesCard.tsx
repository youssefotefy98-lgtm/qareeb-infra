"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import SupplyLines from "@/components/supplies/SupplyLines";
import type { SupplyLine, SupplyStatus } from "@/lib/supplies";
import { BRAND } from "@/lib/site";

type Order = {
  id: string; code: number; status: SupplyStatus; pharmacy: string | null; minutes: number | null; nurse: string | null; items: SupplyLine[];
  list_total: number | null; discount: number | null; delivery_fee: number | null; total: number | null; qareeb_share: boolean; received: boolean; problem: string | null;
};

/** On the tracking page: the supplies the nurse wrote down. Nothing is ordered until the family approves here. */
export default function SuppliesCard({ token }: { token: string }) {
  const supabase = supabaseBrowser();
  const [orders, setOrders] = useState<Order[]>([]);
  const load = useCallback(async () => {
    const { data } = await supabase.rpc("public_supplies", { p_token: token });
    setOrders((data as Order[]) || []);
  }, [supabase, token]);
  useEffect(() => {
    load();
    const id = setInterval(load, 30000);
    window.addEventListener("focus", load);
    return () => { clearInterval(id); window.removeEventListener("focus", load); };
  }, [load]);
  return <>{orders.map((o) => <OrderCard key={o.id} o={o} token={token} reload={load} />)}</>;
}

function OrderCard({ o, token, reload }: { o: Order; token: string; reload: () => Promise<void> }) {
  const supabase = supabaseBrowser();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reporting, setReporting] = useState(false);
  const [problem, setProblem] = useState("");

  async function run(fn: string, args: Record<string, unknown>) {
    setBusy(true); setError("");
    const { error } = await supabase.rpc(fn, { p_token: token, p_order: o.id, ...args });
    if (error) setError(errorText(error));
    await reload();            // after an error too: the price or the step may have changed
    setBusy(false);
  }
  const asking = o.status === "waiting_family";
  const title: Record<string, string> = {
    needs_pharmacy: "بندوّر على صيدلية تانية", waiting_family: "مستلزمات ناقصة عند المريض", sent: "مستنيين رد الصيدلية", accepted: "الصيدلية بتجهّز طلبك",
    on_the_way: "المستلزمات في الطريق ليك", delivered: "المستلزمات وصلت",
  };
  const sub: Record<string, string> = {
    needs_pharmacy: "الصيدلية اعتذرت. هنبعتلك السعر الجديد قبل ما نطلب أي حاجة.",
    waiting_family: `${o.nurse || "الممرض"} كتبها في التقرير، وموجودة في صيدلية ${o.pharmacy}`,
    sent: `بعتنا طلبك لصيدلية ${o.pharmacy}`, accepted: `صيدلية ${o.pharmacy} · المتوقع خلال ${o.minutes} دقيقة`,
    on_the_way: `من صيدلية ${o.pharmacy}`, delivered: `من صيدلية ${o.pharmacy}`,
  };
  return (
    <section className="m-card stack" aria-label="المستلزمات">
      <div><b style={{ fontSize: 17 }}>{title[o.status]}</b><div className="small muted">{sub[o.status]}</div></div>
      <SupplyLines items={o.items} list={o.list_total} discount={o.discount} fee={o.delivery_fee} total={o.total} />
      {asking && (
        <>
          <button className="btn btn-primary" disabled={busy} onClick={() => run("public_supply_answer", { p_approve: true, p_total: o.total })}>موافق، اطلبوها بـ {money(o.total)}</button>
          <button className="btn" disabled={busy} onClick={() => run("public_supply_answer", { p_approve: false })}>مش محتاجها، أو هجيبها بنفسي</button>
          <div className="small muted">هتوصل على عنوان المريض خلال حوالي {o.minutes} دقيقة من قبول الصيدلية، وبتدفع للصيدلية عند الاستلام.{o.qareeb_share && ` ${BRAND.ar} بتاخد نسبة من الصيدلية، والممرض مابياخدش حاجة.`}</div>
        </>
      )}
      {o.status === "delivered" && !o.received && !o.problem && !reporting && (
        <div className="grid-2">
          <button className="btn btn-primary" disabled={busy} onClick={() => run("public_supply_received", { p_ok: true })}>وصلت كاملة</button>
          <button className="btn" disabled={busy} onClick={() => setReporting(true)}>فيه مشكلة</button>
        </div>
      )}
      {o.status === "delivered" && !o.problem && reporting && (
        <div className="stack" style={{ gap: 8 }}>
          <div className="field"><label htmlFor={"p" + o.id}>إيه المشكلة؟</label>
            <textarea id={"p" + o.id} className="textarea" value={problem} onChange={(e) => setProblem(e.target.value)} placeholder="مثلاً: صنف ناقص، أو نوع غلط، أو السعر مختلف" /></div>
          <button className="btn btn-primary" disabled={busy || !problem.trim()} onClick={() => run("public_supply_received", { p_ok: false, p_note: problem })}>ابعت ل{BRAND.ar}</button>
        </div>
      )}
      {o.received && !o.problem && <div className="small" style={{ color: "var(--success)" }}>✓ أكّدت إنها وصلت كاملة</div>}
      {o.problem && <div className="alert alert-info">وصلتنا المشكلة: {`"${o.problem}"`}. هنكلمك ونحلها مع الصيدلية.</div>}
      {error && <div className="alert alert-danger" role="alert">{error}</div>}
    </section>
  );
}
