"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import SupplyLines from "@/components/supplies/SupplyLines";
import type { SupplyLine, SupplyStatus } from "@/lib/supplies";
import { useT } from "@/components/I18n";

type Order = {
  code: number; status: SupplyStatus; pharmacy: string; district: string | null; minutes: number; items: SupplyLine[];
  list_total: number; discount: number; delivery_fee: number; total: number; qareeb_amount: number;
  deliver_to: { name: string; phone: string; address: string; maps_url: string | null } | null;
};
const REASONS = [{ key: "out_of_stock", label: "صنف مش موجود" }, { key: "closed", label: "الصيدلية قافلة" }, { key: "no_delivery", label: "مفيش حد يوصّل" }, { key: "other", label: "سبب تاني" }];

/** What the pharmacy opens from WhatsApp: one order, one next step. No sign-in; the link is only for this order. */
export default function PharmacyOrder({ token }: { token: string }) {
  const { t, all } = useT();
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
        <div className="row-between"><div className="sub">{o ? t("صيدلية {pharmacy} · طلب #{code}", { pharmacy: o.pharmacy, code: o.code }) : t("{brand}")}</div>
          <img src="/logo-mark.svg" alt={t("{brand}")} width={40} height={40} style={{ background: "#fff", borderRadius: 12, padding: 4 }} /></div>
        <h1 style={{ marginTop: 10, fontSize: 23 }} aria-live="polite">{title}</h1><div className="sub" style={{ marginTop: 4 }}>{sub}</div>
      </header>
      <div className="m-body">{error && <div className="alert alert-danger" role="alert">{error}</div>}{body}</div>
    </div>
  );
  if (declined) return shell(t("اتسجل اعتذاركم"), t("شكراً لردكم. مش مطلوب منكم حاجة في الطلب ده."));
  if (o === undefined) return shell(t("بيحمّل..."), "");
  if (o === null) return shell(t("اللينك ده مابقاش شغال"), t("الطلب اتنقل أو اتقفل. لو فيه استفسار كلموا {brand}."));

  const live = o.status === "accepted" || o.status === "on_the_way";
  const [title, sub] = ({
    sent: [t("طلب مستلزمات جديد"), t("العميل وافق ومستني في {x}", { x: o.district || t("منطقتكم") })],
    accepted: [t("جهّزوا الطلب"), t("المتفق عليه يوصل خلال {minutes} دقيقة", { minutes: o.minutes })],
    on_the_way: [t("الطلب في الطريق"), t("دوسوا «وصل» أول ما العميل يستلم")],
    delivered: [t("الطلب اتسلّم"), t("شكراً ليكم")],
    cancelled: [t("الطلب اتلغى"), t("ماتجهزوش حاجة، ونعتذر لكم")],
  } as Record<string, [string, string]>)[o.status] || [t("الطلب اتقفل"), ""];

  return shell(title, sub, (
    <>
      {o.deliver_to && (
        <div className="m-card stack">
          <div><div className="small muted">{t("التوصيل لـ")}</div><b>{o.deliver_to.name}</b><div>{o.deliver_to.address}</div><div className="small muted">{o.district}</div></div>
          <div className="grid-2">
            <a className="btn" href={`tel:${o.deliver_to.phone}`}>{t("كلّم العميل")}</a>
            {o.deliver_to.maps_url && <a className="btn" href={o.deliver_to.maps_url} target="_blank" rel="noreferrer">{t("افتح الخريطة")}</a>}
          </div>
        </div>
      )}
      <div className="m-card">
        <b>{t("المطلوب")}</b>
        <div style={{ marginTop: 8 }}><SupplyLines items={o.items} list={o.list_total} discount={o.discount} fee={o.delivery_fee} total={o.total} /></div>
        {Number(o.qareeb_amount) > 0 && <div className="small muted" style={{ marginTop: 8 }}>{t("نسبة {brand} على الطلب ده {qareeb_amount}، وبتتحاسب معانا بعدين.", { qareeb_amount: money(o.qareeb_amount) })}</div>}
      </div>
      {o.status === "sent" && !declining && <>
        <button className="btn btn-primary" disabled={busy} onClick={() => step("accept")}>{t("كله موجود، نقبل الطلب")}</button>
        <button className="btn" disabled={busy} onClick={() => setDeclining(true)}>{t("مش هنقدر")}</button>
        <div className="small muted">{t("العنوان ورقم العميل هيظهروا بعد القبول.")}</div>
      </>}
      {o.status === "accepted" && !declining && <>
        <button className="btn btn-primary" disabled={busy} onClick={() => step("on_the_way")}>{t("الطلب خرج للتوصيل")}</button>
        <button className="btn btn-ghost" disabled={busy} onClick={() => setDeclining(true)}>{t("حصلت مشكلة ومش هنقدر نكمّل")}</button>
      </>}
      {o.status === "on_the_way" && <button className="btn btn-primary" disabled={busy} onClick={() => step("delivered")}>{t("وصل والعميل دفع {total}", { total: money(o.total) })}</button>}
      {declining && (o.status === "sent" || o.status === "accepted") && (
        <div className="m-card stack">
          <b>{t("إيه السبب؟")}</b>
          <div className="grid-2">{all(REASONS).map((r) => <button key={r.key} className="btn" disabled={busy} onClick={() => step("decline", r.key)}>{r.label}</button>)}</div>
          <button className="btn btn-ghost btn-sm" onClick={() => setDeclining(false)}>{t("رجوع")}</button>
        </div>
      )}
      {live && <div className="small muted">{t("العنوان والموبايل للتوصيل بس، وبيختفوا من هنا بعد التسليم.")}</div>}
    </>
  ));
}
