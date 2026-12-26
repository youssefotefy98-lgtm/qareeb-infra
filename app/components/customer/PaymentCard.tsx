"use client";

import { useState } from "react";
import { money } from "@/lib/format";
import { useT } from "@/components/I18n";

export type Payment = {
  required: boolean; deposit_due: number; paid: number; status: string; left: number; deposit_left: number;
  items: { amount: number; method: string; status: string; note: string | null; at: string }[];
  card?: boolean; instapay: string | null; wallet: string | null; account_name: string | null;
};

const METHODS = [
  { key: "instapay", label: "إنستاباي" },
  { key: "wallet", label: "محفظة" },
  { key: "transfer", label: "تحويل بنكي" },
];

// Tracking page: what to pay, where to send it, and the receipt upload
export default function PaymentCard({ token, code, p, requestStatus, onDone, sessions = 1, week = 0 }: {
  token: string; code: number; p: Payment; requestStatus: string; onDone: () => void; sessions?: number; week?: number;
}) {
  const { t, all } = useT();
  const pending = p.items.filter((i) => i.status === "pending");
  const rejected = p.items.filter((i) => i.status === "rejected").slice(-1)[0];
  const needDeposit = p.required && p.deposit_left > 0 && p.status !== "waived";
  const fullUpfront = needDeposit && Number(p.deposit_due) >= Number(p.paid) + Number(p.left);
  const [amount, setAmount] = useState<number>(needDeposit ? p.deposit_left : p.left);
  const [method, setMethod] = useState(p.instapay ? "instapay" : p.wallet ? "wallet" : "instapay");
  const [ref, setRef] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const verb = p.card ? t("ادفع") : t("حوّل");
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  if (requestStatus === "cancelled") return null;
  if (p.left <= 0) {
    return <div className="m-card pay-done">{t("✓ الحساب متدفع بالكامل ({paid}). شكراً ليك.", { paid: money(p.paid) })}</div>;
  }

  const copy = (v: string) => { navigator.clipboard.writeText(v); setCopied(v); setTimeout(() => setCopied(null), 1500); };
  const choices = needDeposit && p.deposit_left < p.left
    ? [{ v: p.deposit_left, label: `${sessions > 1 ? t("أول أسبوع") : t("تأكيد الحجز")} ${money(p.deposit_left)}`, hint: sessions > 1 ? t("والباقي أسبوع بأسبوع") : t("والباقي بعد الزيارة") }, { v: p.left, label: `${sessions > 1 ? t("الباقة كاملة") : t("المبلغ كامل")} ${money(p.left)}`, hint: t("وخلاص مفيش حساب بعد كده") }]
    : p.card && !needDeposit && sessions > 1 && week > 0 && week < p.left
    ? [{ v: week, label: t("الأسبوع الجاي {week}", { week: money(week) }), hint: t("والباقي أسبوع بأسبوع") }, { v: p.left, label: t("باقي الباقة {left}", { left: money(p.left) }), hint: t("وخلاص مفيش حساب بعد كده") }]
    : null;

  async function payByCard() {
    setBusy(true); setMsg(null);
    const res = await fetch("/api/card/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, amount }) }).catch(() => null);
    const j = await res?.json().catch(() => ({})) || {};
    if (j.url) { window.location.href = j.url; return; }        // stays busy while the payment page opens
    setBusy(false);
    if (j.paid) { onDone(); return; }
    setMsg({ kind: "danger", text: j.error || t("حصلت مشكلة، جرّب تاني") });
  }

  async function send() {
    setMsg(null);
    if (!file && !ref.trim()) { setMsg({ kind: "danger", text: t("ارفع صورة التحويل أو اكتب رقم العملية") }); return; }
    setBusy(true);
    const fd = new FormData();
    fd.set("token", token); fd.set("amount", String(amount)); fd.set("method", method); fd.set("reference", ref);
    if (file) fd.set("file", file);
    const res = await fetch("/api/pay", { method: "POST", body: fd });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setMsg({ kind: "danger", text: j.error || t("حصلت مشكلة، جرّب تاني") }); return; }
    setMsg({ kind: "success", text: t("استلمنا التحويل ✓ هنراجعه ونأكدلك على واتساب خلال دقايق.") });
    setFile(null); setRef("");
    onDone();
  }

  return (
    <div className="m-card stack pay-card" id="pay">
      <div className="row-between">
        <b>{sessions > 1 ? (needDeposit ? t("ادفع أول أسبوع عشان الباقة تتأكد") : t("دفع الباقة")) : fullUpfront ? t("ادفع عشان الحجز يتأكد") : needDeposit ? t("ادفع وأكّد حجزك") : requestStatus === "completed" ? t("باقي الحساب") : t("الدفع")}</b>
        <span className={"chip " + (p.paid > 0 ? "chip-success" : "chip-warning")}>{p.paid > 0 ? t("اتدفع {paid}", { paid: money(p.paid) }) : t("لسه مادفعتش")}</span>
      </div>
      {needDeposit ? (
        <div className="small">{sessions > 1
          ? <>{t("الباقة بتتدفع أسبوع بأسبوع: {verb}", { verb })}{" "}<b>{money(p.deposit_left)}</b>{" "}{t("دلوقتي والممرض بيتأكد بعد ما الفلوس توصل، وهنفكرك قبل الأسبوع اللي بعده.")}</>
          : fullUpfront
          ? <>{t("الخدمة بتتدفع مقدماً: {verb}", { verb })}{" "}<b>{money(p.deposit_left)}</b>{" "}{t("والممرض بيتأكد بعد ما الفلوس توصل.")}</>
          : <>{verb} <b>{money(p.deposit_left)}</b>{" "}{t("والممرض بيتأكد بعد ما الفلوس توصل، والباقي بعد الزيارة. تقدر تدفع المبلغ كامل لو تحب.")}</>}</div>
      ) : (
        <div className="small">{t("المتبقي عليك")}{" "}<b>{money(p.left)}</b>{requestStatus === "completed" ? p.card ? "." : t("، حوّله على أي وسيلة من دول.") : t("، تقدر تدفعه دلوقتي أو بعد الزيارة.")}</div>
      )}

      {rejected && pending.length === 0 && (
        <div className="alert alert-danger small">{t("آخر تحويل ماتأكدش: {note}", { note: rejected.note })}</div>
      )}
      {pending.length > 0 && (
        <div className="alert alert-info small">{t("بنراجع تحويل {x} دلوقتي، هنأكدلك على واتساب.", { x: money(pending.reduce((s, i) => s + Number(i.amount), 0)) })}</div>
      )}

      {p.card ? null : (p.instapay || p.wallet) ? (
        <div className="pay-dest">
          {p.instapay && (
            <button type="button" className="pay-line" onClick={() => copy(p.instapay!)}>
              <span>{t("إنستاباي")}</span><b dir="ltr">{p.instapay}</b><span className="small muted">{copied === p.instapay ? t("اتنسخ ✓") : t("انسخ")}</span>
            </button>
          )}
          {p.wallet && (
            <button type="button" className="pay-line" onClick={() => copy(p.wallet!)}>
              <span>{t("محفظة")}</span><b dir="ltr">{p.wallet}</b><span className="small muted">{copied === p.wallet ? t("اتنسخ ✓") : t("انسخ")}</span>
            </button>
          )}
          {p.account_name && <div className="small muted">{t("باسم: {account_name}", { account_name: p.account_name })}</div>}
          <div className="small muted">{t("اكتب في ملاحظة التحويل رقم الطلب #{code}", { code })}</div>
        </div>
      ) : (
        <div className="small muted">{t("هنبعتلك بيانات التحويل على واتساب.")}</div>
      )}

      {choices && (
        <div className="pay-choices" role="radiogroup" aria-label={t("المبلغ")}>
          {choices.map((c) => (
            <button key={c.v} type="button" role="radio" aria-checked={amount === c.v}
              className={"pay-choice" + (amount === c.v ? " on" : "")} onClick={() => setAmount(c.v)}>
              <b>{c.label}</b><span className="small muted">{c.hint}</span>
            </button>
          ))}
        </div>
      )}

      {p.card && <>
        <button className="btn btn-primary" disabled={busy || !amount} onClick={payByCard}>{busy ? t("بنفتح صفحة الدفع...") : t("💳 ادفع {amount} بالفيزا أو ماستركارد", { amount: money(amount) })}</button>
        <div className="small muted">{t("بيانات الكارت بتتكتب عند شركة الدفع، ومابتوصلش لينا. مش معاك كارت؟ كلمنا على واتساب ونرتّب الدفع كاش.")}</div>
      </>}

      {!p.card && <details className="pay-form" open={needDeposit && pending.length === 0}>
        <summary>{t("حوّلت؟ ابعت لنا إثبات التحويل")}</summary>
        <div className="stack" style={{ marginTop: 10 }}>
          <label className="field">
            <span>{t("المبلغ اللي حوّلته")}</span>
            <input className="input" type="number" inputMode="numeric" min={1} max={p.left} value={amount || ""} onChange={(e) => setAmount(Number(e.target.value))} />
          </label>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {all(METHODS).map((m) => (
              <button key={m.key} type="button" className={"btn btn-sm" + (method === m.key ? " btn-primary" : "")} onClick={() => setMethod(m.key)}>{m.label}</button>
            ))}
          </div>
          <label className="btn pay-upload">
            <input type="file" hidden accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} />
            {file ? `✓ ${file.name.length > 28 ? file.name.slice(0, 25) + "..." : file.name}` : t("📷 ارفع صورة التحويل")}
          </label>
          <label className="field">
            <span>{t("أو رقم العملية / الرقم اللي حوّلت منه")}</span>
            <input className="input" value={ref} onChange={(e) => setRef(e.target.value)} placeholder={t("مثلاً 01012345678")} />
          </label>
          <button className="btn btn-primary" disabled={busy || !amount} onClick={send}>{busy ? t("بيتبعت...") : t("ابعت")}</button>
        </div>
      </details>}
      {msg && <div className={"alert alert-" + msg.kind}>{msg.text}</div>}
    </div>
  );
}
