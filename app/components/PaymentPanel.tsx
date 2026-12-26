"use client";

import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { dateTime, errorText, money } from "@/lib/format";

export type PaymentRow = {
  id: string; amount: number; method: string; status: "pending" | "confirmed" | "rejected"; source: string;
  reference: string | null; receipt_path: string | null; note: string | null; created_at: string;
  collected_by_nurse: string | null; kind?: "payment" | "refund";
};
export type PayState = {
  id: string; code: number; status: string; total: number | null; deposit_due: number; paid_amount: number;
  payment_status: string; deposit_waived_note?: string | null; payments: PaymentRow[];
  refund_due?: number; refunded_amount?: number; price_confirmed_at?: string | null;
};

export const METHOD_LABEL: Record<string, string> = {
  instapay: "إنستاباي", wallet: "محفظة", transfer: "تحويل بنكي", cash: "كاش", card: "كارت",
};
const SOURCE: Record<string, string> = { customer: "من لينك المتابعة", whatsapp: "صورة على واتساب", nurse: "الممرض استلمه", admin: "سجلته الإدارة" };

/** Small chip for the request list */
export function payChip(r: PayState): { cls: string; text: string } | null {
  if (Number(r.refund_due || 0) > Number(r.refunded_amount || 0)) return { cls: "chip-danger", text: "💸 مستحق استرداد" };
  if ((r.payments || []).some((p) => p.status === "pending")) return { cls: "chip-warning", text: "💳 تحويل مستني مراجعة" };
  if (r.status === "cancelled") return null;
  // nothing is owed before management sets the final price
  if (r.price_confirmed_at === null) return null;
  if (Number(r.paid_amount) > Number(r.total)) return { cls: "chip-danger", text: "دفع زيادة" };
  if (r.payment_status === "paid") return { cls: "chip-success", text: "متدفع" };
  if (r.payment_status === "waived") return { cls: "chip", text: "من غير دفع مقدم" };
  if (r.payment_status === "deposit_paid") return { cls: "chip-success", text: "دفعة التأكيد وصلت" };
  if (Number(r.deposit_due) > 0 && r.status !== "completed") return { cls: "chip-danger", text: "لسه مادفعش" };
  if (r.status === "completed" && Number(r.total) > Number(r.paid_amount)) return { cls: "chip-danger", text: "باقي فلوس" };
  return null;
}

export function depositMissing(r: PayState) {
  return Number(r.deposit_due) > 0 && Number(r.paid_amount) < Number(r.deposit_due) && r.payment_status !== "waived";
}

export default function PaymentPanel({ r, onChanged }: { r: PayState; onChanged: () => void }) {
  const supabase = supabaseBrowser();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);
  const [receipt, setReceipt] = useState<Record<string, string>>({});
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [rejectFor, setRejectFor] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [manual, setManual] = useState({ amount: "", method: "instapay", byNurse: false });
  const [waiveNote, setWaiveNote] = useState("");
  const owedBack = Math.max(Number(r.refund_due || 0) - Number(r.refunded_amount || 0), 0);
  const [refund, setRefund] = useState({ amount: owedBack ? String(owedBack) : "", method: (r.payments || []).some((p) => p.method === "card" && p.source === "customer") ? "card" : "instapay", note: "" });

  const left = Math.max(Number(r.total || 0) - Number(r.paid_amount || 0), 0);
  const pays = [...(r.payments || [])].sort((a, b) => b.created_at.localeCompare(a.created_at));

  async function run(fn: () => PromiseLike<{ error: unknown }>, ok: string) {
    setBusy(true); setMsg(null);
    const { error } = await fn();
    setBusy(false);
    if (error) setMsg({ kind: "danger", text: errorText(error) });
    else { setMsg({ kind: "success", text: ok }); onChanged(); }
  }
  // the money goes back through the payment company, and is recorded only when they say it went
  const byCard = Math.max(0, pays.filter((p) => p.method === "card" && p.status === "confirmed" && p.source === (p.kind === "refund" ? "admin" : "customer") && !!p.reference)
    .reduce((s, p) => s + (p.kind === "refund" ? -1 : 1) * Number(p.amount), 0));
  const viaCard = byCard > 0 && refund.method === "card";
  async function cardRefund(): Promise<{ error: unknown }> {
    const res = await fetch("/api/admin/card", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ request: r.id, amount: Number(refund.amount) }) }).catch(() => null);
    const j = await res?.json().catch(() => ({})) || {};
    return { error: res?.ok ? null : j.error || "مفيش رد من السيرفر. ماترجّعش المبلغ بطريقة تانية قبل ما تتأكد" };
  }
  async function showReceipt(p: PaymentRow) {
    if (!p.receipt_path) return;
    const { data, error } = await supabase.storage.from("payment-receipts").createSignedUrl(p.receipt_path, 600);
    if (error || !data) setMsg({ kind: "danger", text: "الصورة مش متاحة" });
    else setReceipt((x) => ({ ...x, [p.id]: data.signedUrl }));
  }

  return (
    <>
      <h3 className="section-title">الدفع</h3>
      <div className="price-row"><span>{Number(r.deposit_due) > 0 && Number(r.deposit_due) >= Number(r.total) ? "مطلوب مقدماً قبل الحركة (كامل)" : "دفعة التأكيد قبل الحركة"}</span><span>{Number(r.deposit_due) > 0 ? money(r.deposit_due) : "مفيش"}</span></div>
      <div className="price-row" style={{ color: "var(--success)" }}><span>اتدفع</span><span>{money(r.paid_amount)}</span></div>
      <div className="price-row"><span>الباقي على العميل</span><span>{money(left)}</span></div>
      {r.payment_status === "waived" && <div className="small muted">من غير دفع مقدم{r.deposit_waived_note ? `: ${r.deposit_waived_note}` : ""}</div>}
      {msg && <div className={"alert alert-" + msg.kind} style={{ marginTop: 8 }}>{msg.text}</div>}

      {pays.length > 0 && (
        <div style={{ marginTop: 8 }}>
          {pays.map((p) => (
            <div key={p.id} className="pay-row">
              <div className="stack" style={{ gap: 4 }}>
                <div>{p.kind === "refund" && <span className="chip chip-danger" style={{ marginInlineEnd: 6 }}>استرداد</span>}<b>{money(p.amount)}</b> · {METHOD_LABEL[p.method] || p.method} · <span className="small muted">{p.kind === "refund" ? "اترجع للعميل" : SOURCE[p.source] || p.source} · {dateTime(p.created_at)}</span></div>
                {p.reference && <div className="small">مرجع: <span className="ltr">{p.reference}</span></div>}
                {p.note && <div className="small muted">{p.note}</div>}
                {p.receipt_path && !receipt[p.id] && <button className="btn btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => showReceipt(p)}>اعرض صورة التحويل</button>}
                {receipt[p.id] && (p.receipt_path?.endsWith(".pdf")
                  ? <a href={receipt[p.id]} target="_blank" rel="noreferrer">افتح الـ PDF</a>
                  : <a href={receipt[p.id]} target="_blank" rel="noreferrer"><img className="pay-receipt" src={receipt[p.id]} alt="صورة التحويل" /></a>)}
                {p.status === "pending" && (
                  <div className="stack" style={{ gap: 6, marginTop: 4 }}>
                    <div className="small muted">اتأكد إن المبلغ وصل الحساب فعلاً قبل ما تأكد.{p.source === "whatsapp" ? " المبلغ هنا تقديري، صححه لو مختلف." : ""}</div>
                    <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                      <input className="input" style={{ width: 110 }} type="number" min={1} aria-label="المبلغ اللي وصل"
                        value={amounts[p.id] ?? String(Number(p.amount))} onChange={(e) => setAmounts((x) => ({ ...x, [p.id]: e.target.value }))} />
                      <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => run(
                        () => supabase.rpc("review_payment", { p_payment: p.id, p_ok: true, p_note: null, p_amount: Number(amounts[p.id] ?? p.amount) }),
                        "اتأكد ووصل العميل رسالة.")}>✓ وصل</button>
                      <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => { setRejectFor(p.id); setReason(""); }}>✗ ماوصلش</button>
                    </div>
                    {rejectFor === p.id && (
                      <div className="row" style={{ gap: 6 }}>
                        <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="السبب، هيوصل للعميل (مثلاً: المبلغ ماوصلش لسه)" />
                        <button className="btn btn-sm btn-danger" disabled={busy || !reason.trim()} onClick={() => run(
                          () => supabase.rpc("review_payment", { p_payment: p.id, p_ok: false, p_note: reason }), "اترفض ووصل العميل السبب.")}>ارفض</button>
                      </div>
                    )}
                  </div>
                )}
              </div>
              <span className={"chip " + (p.status === "confirmed" ? "chip-success" : p.status === "pending" ? "chip-warning" : "chip-danger")}>
                {p.status === "confirmed" ? "اتأكد" : p.status === "pending" ? "مستني" : "اترفض"}
              </span>
            </div>
          ))}
        </div>
      )}

      {r.status !== "cancelled" && left > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary className="small" style={{ cursor: "pointer", color: "var(--brand)", fontWeight: 600 }}>سجّل فلوس وصلت</summary>
          <div className="stack" style={{ marginTop: 10 }}>
            <div className="grid-2">
              <div className="field">
                <label>المبلغ</label>
                <input className="input" type="number" min={1} max={left} value={manual.amount} onChange={(e) => setManual({ ...manual, amount: e.target.value })} placeholder={String(left)} />
              </div>
              <div className="field">
                <label>الطريقة</label>
                <select className="select" value={manual.method} onChange={(e) => setManual({ ...manual, method: e.target.value })}>
                  {Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
            </div>
            {manual.method === "cash" && (
              <label className="row small" style={{ gap: 6 }}>
                <input type="checkbox" checked={manual.byNurse} onChange={(e) => setManual({ ...manual, byNurse: e.target.checked })} />
                الممرض هو اللي استلم الكاش (هيتخصم من مستحقاته)
              </label>
            )}
            <button className="btn btn-sm" disabled={busy || !Number(manual.amount)} onClick={() => run(
              () => supabase.rpc("record_payment", { p_request: r.id, p_amount: Number(manual.amount), p_method: manual.method, p_by_nurse: manual.method === "cash" && manual.byNurse }),
              "اتسجل.")}>سجّل</button>
          </div>
        </details>
      )}


      {(owedBack > 0 || Number(r.paid_amount) > 0) && (
        <details style={{ marginTop: 10 }} open={owedBack > 0}>
          <summary className="small" style={{ cursor: "pointer", color: owedBack > 0 ? "var(--danger)" : "var(--ink-muted)", fontWeight: 600 }}>
            {owedBack > 0 ? `💸 مستحق للعميل ${money(owedBack)}، سجّل الاسترداد بعد ما ترجّعه` : "استرداد للعميل (شكوى أو تعويض)"}
          </summary>
          <div className="stack" style={{ marginTop: 10 }}>
            <div className="small muted">{viaCard ? `المبلغ بيرجع على كارت العميل على طول (لحد ${money(byCard)})، وبيوصله واتساب.` : "رجّع الفلوس خلال 7 أيام بنفس طريقة الدفع، وبعدين سجّلها هنا. العميل هيوصله واتساب."}</div>
            <div className="grid-2">
              <div className="field"><label>المبلغ</label>
                <input className="input" type="number" min={1} max={Number(r.paid_amount)} value={refund.amount} onChange={(e) => setRefund({ ...refund, amount: e.target.value })} /></div>
              <div className="field"><label>رجعته على</label>
                <select className="select" value={refund.method} onChange={(e) => setRefund({ ...refund, method: e.target.value })}>
                  {Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select></div>
            </div>
            <input className="input" value={refund.note} onChange={(e) => setRefund({ ...refund, note: e.target.value })} placeholder="ملاحظة (مثلاً: رقم العملية)" />
            {viaCard
              ? <button className="btn btn-sm btn-danger" disabled={busy || !Number(refund.amount)} onClick={() => run(cardRefund, "الفلوس رجعت على كارت العميل ووصله رسالة.")}>{busy ? "بيرجّع..." : "رجّع على الفيزا"}</button>
              : <button className="btn btn-sm" disabled={busy || !Number(refund.amount)} onClick={() => run(
                () => supabase.rpc("record_refund", { p_request: r.id, p_amount: Number(refund.amount), p_method: refund.method, p_note: refund.note || null }),
                "اتسجل الاسترداد ووصل العميل رسالة.")}>سجّل الاسترداد</button>}
          </div>
        </details>
      )}

      {depositMissing(r) && ["new", "offered", "nurse_accepted"].includes(r.status) && (
        <details style={{ marginTop: 8 }}>
          <summary className="small" style={{ cursor: "pointer", color: "var(--ink-muted)", fontWeight: 600 }}>أكّد من غير دفع مقدم (عميل نعرفه)</summary>
          <div className="row" style={{ gap: 6, marginTop: 8 }}>
            <input className="input" value={waiveNote} onChange={(e) => setWaiveNote(e.target.value)} placeholder="السبب، بيتسجل في سجل النشاط" />
            <button className="btn btn-sm" disabled={busy || !waiveNote.trim()} onClick={() => run(
              () => supabase.rpc("waive_deposit", { p_request: r.id, p_note: waiveNote }), "تمام، من غير دفع مقدم. تقدر تأكد الحركة.")}>اسمح</button>
          </div>
        </details>
      )}
    </>
  );
}
