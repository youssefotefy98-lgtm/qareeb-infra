"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { dateTime, errorText, money } from "@/lib/format";

type Payout = { id: string; period_start: string; period_end: string; gross: number; bonuses: number; deductions: number; net: number; status: string; paid_at: string | null; nurses: { full_name: string; phone: string } | null };
type Invoice = { id: string; amount: number; paid_amount: number; method: string | null; issued_at: string; requests: { id: string; code: number; scheduled_at: string; customers: { full_name: string; phone: string } | null; services: { name_ar: string } | null; visits: { nurses: { full_name: string } | null }[] } | null };

const METHOD: Record<string, string> = { cash: "كاش", instapay: "إنستاباي", wallet: "محفظة", transfer: "تحويل", card: "كارت" };

export default function FinanceBoard() {
  const supabase = supabaseBrowser();
  const [tab, setTab] = useState<"invoices" | "payouts">("invoices");
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [showPaid, setShowPaid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);

  const load = useCallback(async () => {
    const [p, i] = await Promise.all([
      supabase.from("payouts").select("id, period_start, period_end, gross, bonuses, deductions, net, status, paid_at, nurses(full_name, phone)").order("period_start", { ascending: false }).order("net", { ascending: false }).limit(200),
      supabase.from("invoices").select("id, amount, paid_amount, method, issued_at, requests(id, code, scheduled_at, customers(full_name, phone), services(name_ar), visits(nurses(full_name)))").order("issued_at", { ascending: false }).limit(200),
    ]);
    setPayouts((p.data as unknown as Payout[]) || []);
    setInvoices((i.data as unknown as Invoice[]) || []);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  async function act(fn: () => Promise<{ error: unknown }>, ok: string) {
    setBusy(true); setMsg(null);
    const { error } = await fn();
    setBusy(false);
    if (error) setMsg({ kind: "danger", text: errorText(error) }); else { setMsg({ kind: "success", text: ok }); load(); }
  }

  const pay = (inv: Invoice, method: string, byNurse: boolean) => inv.requests && act(
    () => supabase.rpc("record_payment", { p_request: inv.requests!.id, p_amount: Number(inv.amount) - Number(inv.paid_amount), p_method: method, p_by_nurse: byNurse }),
    byNurse ? "اتسجل إن الممرض استلم الكاش، وهيتخصم من مستحقاته." : "اتسجل الدفع.",
  );

  const unpaid = invoices.filter((i) => Number(i.paid_amount) < Number(i.amount));
  const list = showPaid ? invoices : unpaid;
  const cycles = Array.from(new Set(payouts.map((p) => p.period_start)));

  return (
    <>
      <div className="page-head">
        <div><h1>المالية</h1><div className="muted small">تحصيل العملاء، ومستحقات الممرضين كل أسبوعين</div></div>
      </div>
      {msg && <div className={"alert alert-" + msg.kind} style={{ marginBottom: 12 }}>{msg.text}</div>}
      <div className="tabs">
        <button className={"tab" + (tab === "invoices" ? " active" : "")} onClick={() => setTab("invoices")}>تحصيل العملاء <span className="count">{unpaid.length}</span></button>
        <button className={"tab" + (tab === "payouts" ? " active" : "")} onClick={() => setTab("payouts")}>مستحقات الممرضين</button>
      </div>

      {tab === "invoices" && (
        <div className="card" style={{ overflowX: "auto" }}>
          <div className="row-between card-pad" style={{ paddingBottom: 0 }}>
            <span className="small muted">مستحق من العملاء: <b>{money(unpaid.reduce((a, i) => a + Number(i.amount) - Number(i.paid_amount), 0))}</b></span>
            <label className="check small"><input type="checkbox" checked={showPaid} onChange={(e) => setShowPaid(e.target.checked)} /> اعرض اللي اتدفع كمان</label>
          </div>
          <table className="table">
            <thead><tr><th>الطلب</th><th>العميل</th><th>الممرض</th><th>المبلغ</th><th>الحالة</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 && <tr><td colSpan={6} className="empty">مفيش مبالغ مستحقة</td></tr>}
              {list.map((i) => {
                const due = Number(i.amount) - Number(i.paid_amount);
                return (
                  <tr key={i.id}>
                    <td>#{i.requests?.code}<div className="small muted">{i.requests?.services?.name_ar} · {dateTime(i.requests?.scheduled_at)}</div></td>
                    <td>{i.requests?.customers?.full_name}<div className="small"><a className="ltr" href={`tel:${i.requests?.customers?.phone}`}>{i.requests?.customers?.phone}</a></div></td>
                    <td>{i.requests?.visits?.[0]?.nurses?.full_name || "—"}</td>
                    <td><b>{money(i.amount)}</b></td>
                    <td>{due <= 0 ? <span className="chip chip-success">اتدفع {i.method ? METHOD[i.method] : ""}</span> : <span className="chip chip-warning">باقي {money(due)}</span>}</td>
                    <td>
                      {due > 0 && (
                        <div className="row" style={{ flexWrap: "nowrap" }}>
                          <button className="btn btn-sm" disabled={busy} onClick={() => pay(i, "cash", true)} title="الممرض استلم الفلوس من العميل">كاش مع الممرض</button>
                          <button className="btn btn-sm" disabled={busy} onClick={() => pay(i, "instapay", false)}>إنستاباي</button>
                          <button className="btn btn-sm" disabled={busy} onClick={() => pay(i, "cash", false)}>كاش للإدارة</button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === "payouts" && (
        <>
          <div className="row" style={{ marginBottom: 12 }}>
            <button className="btn btn-primary" disabled={busy} onClick={() => act(() => supabase.rpc("generate_payouts"), "اتحسبت مستحقات الدورة الحالية.")}>احسب الدورة الحالية دلوقتي</button>
            <span className="small muted">بتتحسب لوحدها كل ليلة. الكاش اللي الممرض استلمه بيتخصم من مستحقه.</span>
          </div>
          {cycles.length === 0 && <div className="card empty">لسه مفيش مستحقات</div>}
          {cycles.map((c) => {
            const rows = payouts.filter((p) => p.period_start === c);
            return (
              <div key={c} className="card" style={{ marginBottom: 12, overflowX: "auto" }}>
                <div className="card-pad row-between" style={{ paddingBottom: 0 }}>
                  <b>الدورة {c} ← {rows[0]?.period_end}</b>
                  <span className="small muted">الإجمالي {money(rows.reduce((a, r) => a + Number(r.net), 0))}</span>
                </div>
                <table className="table">
                  <thead><tr><th>الممرض</th><th>الزيارات</th><th>كاش معاه</th><th>الصافي</th><th></th></tr></thead>
                  <tbody>
                    {rows.map((p) => (
                      <tr key={p.id}>
                        <td><b>{p.nurses?.full_name}</b><div className="small"><a className="ltr" href={`tel:${p.nurses?.phone}`}>{p.nurses?.phone}</a></div></td>
                        <td>{money(p.gross)}</td>
                        <td>{Number(p.deductions) > 0 ? `-${money(p.deductions)}` : "—"}</td>
                        <td><b>{money(p.net)}</b>{Number(p.net) < 0 && <div className="small" style={{ color: "var(--danger)" }}>هو اللي عليه فلوس للشركة</div>}</td>
                        <td>{p.status === "paid"
                          ? <span className="chip chip-success">اتقبض {p.paid_at ? dateTime(p.paid_at) : ""}</span>
                          : <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => act(() => supabase.rpc("mark_payout_paid", { p_payout: p.id }), "اتسجل إنه اتقبض.")}>اتقبض</button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })}
        </>
      )}
    </>
  );
}
