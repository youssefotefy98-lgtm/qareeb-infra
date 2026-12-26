"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import SupplyLines from "@/components/supplies/SupplyLines";
import type { SupplyLine, SupplyStatus } from "@/lib/supplies";
import { BRAND } from "@/lib/site";

type Order = {
  code: number; status: SupplyStatus; pharmacy: string; district: string | null; minutes: number; items: SupplyLine[];
  list_total: number; discount: number; delivery_fee: number; total: number; qareeb_amount: number;
  deliver_to: { name: string; phone: string; address: string; maps_url: string | null } | null;
};
const REASONS = [{ key: "out_of_stock", label: "صنف مش موجود" }, { key: "closed", label: "الصيدلية قافلة" }, { key: "no_delivery", label: "مفيش حد يوصّل" }, { key: "other", label: "سبب تاني" }];

/** What the pharmacy opens from WhatsApp: one order, one next step. No sign-in; the link is only for this order. */
export default function PharmacyOrder({ token }: { token: string }) {
  const supabase = supabaseBrowser();
  const [o, setO] = useState<Order | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [declining, setDeclining] = useState(false);
  const [declined, setDeclined] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("public_pharmacy_order", { p_token: token });
    if (error && !/invalid input/i.test(error.message)) { setError(errorText(error)); return; }   // no connection: keep what is on the screen
    setO((data as Order) || null);
  }, [supabase, token]);
  useEffect(() => {
    load();
    const id = setInterval(load, 30000);
    window.addEventListener("focus", load);
    return () => { clearInterval(id); window.removeEventListener("focus", load); };
  }, [load]);

  async function step(p_step: string, p_reason?: string) {
    setBusy(true); setError("");
    const { error } = await supabase.rpc("public_pharmacy_step", { p_token: token, p_step, p_reason: p_reason || null });
    if (error) setError(errorText(error));
    else if (p_step === "decline") { setDeclined(true); setBusy(false); return; }
    await load();
    setBusy(false);
  }

  const shell = (title: string, sub: string, body?: React.ReactNode) => (
    <div className="m-shell" style={{ paddingBottom: 24 }}>
      <header className="m-head">
        <div className="row-between"><div className="sub">{o ? `صيدلية ${o.pharmacy} · طلب #${o.code}` : BRAND.ar}</div>
          <img src="/logo-mark.svg" alt={BRAND.ar} width={40} height={40} style={{ background: "#fff", borderRadius: 12, padding: 4 }} /></div>
        <h1 style={{ marginTop: 10, fontSize: 23 }} aria-live="polite">{title}</h1><div className="sub" style={{ marginTop: 4 }}>{sub}</div>
      </header>
      <div className="m-body">{error && <div className="alert alert-danger" role="alert">{error}</div>}{body}</div>
    </div>
  );
  if (declined) return shell("اتسجل اعتذاركم", "شكراً لردكم. مش مطلوب منكم حاجة في الطلب ده.");
  if (o === undefined) return shell("بيحمّل...", "");
  if (o === null) return shell("اللينك ده مابقاش شغال", `الطلب اتنقل أو اتقفل. لو فيه استفسار كلموا ${BRAND.ar}.`);

  const live = o.status === "accepted" || o.status === "on_the_way";
  const [title, sub] = ({
    sent: ["طلب مستلزمات جديد", `العميل وافق ومستني في ${o.district || "منطقتكم"}`],
    accepted: ["جهّزوا الطلب", `المتفق عليه يوصل خلال ${o.minutes} دقيقة`],
    on_the_way: ["الطلب في الطريق", "دوسوا «وصل» أول ما العميل يستلم"],
    delivered: ["الطلب اتسلّم", "شكراً ليكم"],
    cancelled: ["الطلب اتلغى", "ماتجهزوش حاجة، ونعتذر لكم"],
  } as Record<string, [string, string]>)[o.status] || ["الطلب اتقفل", ""];

  return shell(title, sub, (
    <>
      {o.deliver_to && (
        <div className="m-card stack">
          <div><div className="small muted">التوصيل لـ</div><b>{o.deliver_to.name}</b><div>{o.deliver_to.address}</div><div className="small muted">{o.district}</div></div>
          <div className="grid-2">
            <a className="btn" href={`tel:${o.deliver_to.phone}`}>كلّم العميل</a>
            {o.deliver_to.maps_url && <a className="btn" href={o.deliver_to.maps_url} target="_blank" rel="noreferrer">افتح الخريطة</a>}
          </div>
        </div>
      )}
      <div className="m-card">
        <b>المطلوب</b>
        <div style={{ marginTop: 8 }}><SupplyLines items={o.items} list={o.list_total} discount={o.discount} fee={o.delivery_fee} total={o.total} /></div>
        {Number(o.qareeb_amount) > 0 && <div className="small muted" style={{ marginTop: 8 }}>نسبة {BRAND.ar} على الطلب ده {money(o.qareeb_amount)}، وبتتحاسب معانا بعدين.</div>}
      </div>
      {o.status === "sent" && !declining && <>
        <button className="btn btn-primary" disabled={busy} onClick={() => step("accept")}>كله موجود، نقبل الطلب</button>
        <button className="btn" disabled={busy} onClick={() => setDeclining(true)}>مش هنقدر</button>
        <div className="small muted">العنوان ورقم العميل هيظهروا بعد القبول.</div>
      </>}
      {o.status === "accepted" && !declining && <>
        <button className="btn btn-primary" disabled={busy} onClick={() => step("on_the_way")}>الطلب خرج للتوصيل</button>
        <button className="btn btn-ghost" disabled={busy} onClick={() => setDeclining(true)}>حصلت مشكلة ومش هنقدر نكمّل</button>
      </>}
      {o.status === "on_the_way" && <button className="btn btn-primary" disabled={busy} onClick={() => step("delivered")}>وصل والعميل دفع {money(o.total)}</button>}
      {declining && (o.status === "sent" || o.status === "accepted") && (
        <div className="m-card stack">
          <b>إيه السبب؟</b>
          <div className="grid-2">{REASONS.map((r) => <button key={r.key} className="btn" disabled={busy} onClick={() => step("decline", r.key)}>{r.label}</button>)}</div>
          <button className="btn btn-ghost btn-sm" onClick={() => setDeclining(false)}>رجوع</button>
        </div>
      )}
      {live && <div className="small muted">العنوان والموبايل للتوصيل بس، وبيختفوا من هنا بعد التسليم.</div>}
    </>
  ));
}
