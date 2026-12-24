"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { dateTime } from "@/lib/format";

type Entry = { id: number; at: string; actor_id: string | null; actor_name: string | null; kind: "view" | "action" | "login"; action: string; target: string | null; details: Record<string, unknown> | null };
type Diff = Record<string, { from: unknown; to: unknown }>;

const PAGES: Record<string, string> = {
  "/admin": "الرئيسية", "/admin/requests": "الطلبات", "/admin/live": "التتبع المباشر", "/admin/availability": "إتاحة الممرضين",
  "/admin/nurses": "الممرضين", "/admin/partners": "الشركاء والعمولات", "/admin/finance": "المالية", "/admin/pricing": "الأسعار والخدمات",
  "/admin/promos": "أكواد الخصم", "/admin/team": "فريق الإدارة", "/admin/activity": "سجل النشاط",
  "/admin/customers": "العملاء", "/admin/reports": "التقارير", "/admin/roster": "الروستر", "/admin/hiring": "التوظيف", "/admin/reviews": "التقييمات",
};
const STATUS: Record<string, string> = { new: "جديد", offered: "اتبعت لممرض", nurse_accepted: "الممرض وافق", confirmed: "اتأكد", in_progress: "شغال", completed: "خلص", cancelled: "اتلغى",
  sent: "اتبعت", accepted: "قال متاح", declined: "اعتذر", expired: "انتهى", withdrawn: "اتسحب", approved: "اتقبل", onboarding: "لسه ماتفعلش", rejected: "اترفض", pending: "بيتراجع", paid: "اتقبض", open: "مفتوح", closed: "اتقفل" };
const DELETED: Record<string, string> = { requests: "طلب", offers: "عرض لممرض", visits: "زيارة", payments: "دفعة", invoices: "فاتورة", payouts: "مستحقات ممرض", complaints: "شكوى",
  customers: "ملف عميل", patients: "ملف مريض", shift_claims: "طلب ممرض ياخد زيارة", services: "خدمة", price_rules: "قاعدة سعر", promo_codes: "كود خصم", partners: "شريك", availability: "إتاحة ممرض", nurses: "ممرض" };
const st = (v: unknown) => STATUS[String(v)] || String(v);

/** Turns a raw database change into one plain sentence */
function describe(e: Entry): string {
  if (e.kind === "view") return `فتح صفحة ${PAGES[e.action] || e.action}`;
  if (e.kind === "login") return "دخل على لوحة الإدارة";
  const d = (e.details || {}) as Diff & Record<string, unknown>;
  const ch = (k: string) => (d[k] && typeof d[k] === "object" && "to" in (d[k] as object) ? (d[k] as { to: unknown }).to : undefined);
  const [table, op] = e.action.split(".");
  if (op === "delete") return `مسح ${DELETED[table] || table}${table === "requests" && d.code ? ` #${d.code}` : d.full_name ? ` ${d.full_name}` : ""} نهائي`;
  switch (table) {
    case "team": return { add: `ضاف ${d.full_name} للإدارة`, reset_password: `عمل باسورد جديد لـ ${d.full_name}`, disable: `وقّف حساب ${d.full_name}`, enable: `رجّع حساب ${d.full_name}` }[op] || e.action;
    case "offers":
      if (op === "insert") return "بعت طلب لممرض";
      if (ch("status") === "confirmed") return "أكّد على الممرض يتحرك";
      if (ch("status") === "accepted" || ch("status") === "declined") return `سجّل رد ممرض بالتليفون: ${st(ch("status"))}`;
      return ch("status") === undefined ? "عدّل عرض لممرض" : `غيّر حالة عرض لممرض: ${st(ch("status"))}`;
    case "requests":
      if (op === "insert") return `عمل طلب جديد${d.code ? ` #${d.code}` : ""}`;
      if (ch("status") === "cancelled") return "لغى طلب";
      if (ch("discount_amount") !== undefined) return `عمل خصم ${ch("discount_amount")} ج على طلب`;
      if (ch("admin_note") !== undefined) return "كتب ملاحظة على طلب";
      if (ch("status") !== undefined) return `غيّر حالة طلب لـ ${st(ch("status"))}`;
      return "عدّل طلب";
    case "visits": return op === "insert" ? "اتعملت زيارة بعد التأكيد" : ch("status") ? `غيّر حالة زيارة لـ ${st(ch("status"))}` : "عدّل زيارة";
    case "nurses":
      if (op === "insert") return `ضاف ممرض: ${d.full_name ?? ""}`;
      if (ch("docs_status") !== undefined) return `راجع ورق ممرض: ${st(ch("docs_status"))}`;
      if (ch("status") !== undefined) return `غيّر حالة ممرض لـ ${st(ch("status"))}`;
      if (ch("zone_ids") !== undefined) return "غيّر مناطق ممرض";
      return "عدّل بيانات ممرض";
    case "price_rules": return op === "insert" ? `غيّر سعر خدمة لـ ${d.base_price} ج` : "عدّل قاعدة سعر";
    case "services": return ch("active") !== undefined ? (ch("active") ? "أظهر خدمة للعملاء" : "خبّى خدمة من الحجز") : "عدّل خدمة";
    case "settings": return `غيّر إعداد ${e.target}: ${JSON.stringify(ch("value") ?? d.value ?? "")}`;
    case "promo_codes": return op === "insert" ? `عمل كود خصم ${d.code ?? ""}` : "عدّل كود خصم";
    case "partners": return op === "insert" ? `ضاف شريك ${d.name ?? ""}` : "عدّل بيانات شريك";
    case "partner_settlements": return "سجّل تسوية عمولة شريك";
    case "payouts": return ch("status") === "paid" ? "سجّل إن ممرض قبض" : op === "insert" ? "اتحسبت مستحقات ممرض" : "عدّل مستحقات";
    case "invoices": return ch("paid_amount") !== undefined ? `سجّل دفع ${ch("paid_amount")} ج` : "عدّل فاتورة";
    case "payments": return `سجّل دفعة ${d.amount ?? ""} ج`;
    case "complaints": return ch("status") === "closed" ? "قفل شكوى" : "عدّل شكوى";
    case "customers": return op === "insert" ? `سجّل عميل جديد ${d.full_name ?? ""}` : "عدّل بيانات عميل";
    case "patients": return op === "insert" ? `سجّل مريض ${d.full_name ?? ""}` : "عدّل بيانات مريض";
    case "orientation_sessions": return op === "insert" ? "فتح ميعاد أورينتيشن" : ch("cancelled_at") ? "لغى ميعاد أورينتيشن" : "عدّل ميعاد أورينتيشن";
    case "availability": return "عدّل إتاحة ممرض";
    case "profiles": return "عدّل حساب";
    default: return e.action;
  }
}

export default function ActivityLog() {
  const supabase = supabaseBrowser();
  const params = useSearchParams();
  const [rows, setRows] = useState<Entry[]>([]);
  const [who, setWho] = useState(params.get("who") || "");
  const [kind, setKind] = useState<"" | "action" | "view" | "login">("");
  const [day, setDay] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [limit, setLimit] = useState(200);

  const load = useCallback(async () => {
    let q = supabase.from("activity_log").select("*").order("at", { ascending: false }).limit(limit);
    if (who) q = q.eq("actor_id", who);
    if (kind) q = q.eq("kind", kind);
    if (day) q = q.gte("at", new Date(day + "T00:00:00+02:00").toISOString()).lt("at", new Date(day + "T23:59:59+02:00").toISOString());
    const { data } = await q;
    setRows((data as Entry[]) || []);
  }, [supabase, who, kind, day, limit]);
  useEffect(() => { load(); }, [load]);

  const people = useMemo(() => {
    const m = new Map<string, string>();
    rows.forEach((r) => r.actor_id && m.set(r.actor_id, r.actor_name || "—"));
    return [...m.entries()];
  }, [rows]);

  return (
    <>
      <div className="page-head">
        <div><h1>سجل النشاط</h1><div className="muted small">كل صفحة اتفتحت وكل تغيير اتعمل في لوحة الإدارة، مين عمله وإمتى. بيظهر ليك انت بس.</div></div>
        <button className="btn" onClick={load}>تحديث</button>
      </div>
      <div className="card card-pad row" style={{ marginBottom: 12, alignItems: "flex-end" }}>
        <div className="field" style={{ minWidth: 180 }}><label>الشخص</label>
          <select className="select" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">الكل</option>
            {people.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
            {who && !people.some(([id]) => id === who) && <option value={who}>المختار</option>}
          </select></div>
        <div className="field"><label>النوع</label>
          <div className="row">
            {([["", "الكل"], ["action", "تغييرات"], ["view", "صفحات"], ["login", "دخول"]] as const).map(([k, l]) => (
              <button key={k} className={"btn btn-sm" + (kind === k ? " btn-primary" : "")} onClick={() => setKind(k)}>{l}</button>
            ))}
          </div></div>
        <div className="field"><label>اليوم</label><input className="input" type="date" value={day} onChange={(e) => setDay(e.target.value)} /></div>
      </div>
      <div className="card" style={{ overflowX: "auto" }}>
        <table className="table">
          <thead><tr><th>الوقت</th><th>مين</th><th>عمل إيه</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={4} className="empty">لسه مفيش نشاط متسجل</td></tr>}
            {rows.map((r) => (
              <Fragment key={r.id}>
                <tr>
                  <td className="small" style={{ whiteSpace: "nowrap" }}>{dateTime(r.at)}</td>
                  <td><b>{r.actor_name || "—"}</b></td>
                  <td>
                    <span className={"chip " + (r.kind === "action" ? "chip-brand" : r.kind === "login" ? "chip-success" : "")} style={{ marginInlineEnd: 6 }}>
                      {r.kind === "action" ? "تغيير" : r.kind === "login" ? "دخول" : "صفحة"}
                    </span>
                    {describe(r)}
                  </td>
                  <td>{r.kind === "action" && r.details && <button className="btn btn-sm btn-ghost" onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? "إخفاء" : "التفاصيل"}</button>}</td>
                </tr>
                {open === r.id && (
                  <tr><td colSpan={4}><pre className="ltr small" style={{ whiteSpace: "pre-wrap", margin: 0, background: "var(--surface)", padding: 10, borderRadius: 8 }}>{JSON.stringify(r.details, null, 2)}</pre></td></tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length >= limit && <button className="btn" style={{ marginTop: 10 }} onClick={() => setLimit(limit + 200)}>اعرض أقدم</button>}
    </>
  );
}
