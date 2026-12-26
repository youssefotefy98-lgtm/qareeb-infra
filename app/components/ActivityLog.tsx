"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { dateTime } from "@/lib/format";
import { useT } from "@/components/I18n";
import { tr } from "@/lib/i18n";

type Entry = { id: number; at: string; actor_id: string | null; actor_name: string | null; kind: "view" | "action" | "login"; action: string; target: string | null; details: Record<string, unknown> | null };
type Diff = Record<string, { from: unknown; to: unknown }>;

const PAGES: Record<string, string> = {
  "/admin": "الرئيسية", "/admin/requests": "الطلبات", "/admin/live": "التتبع المباشر", "/admin/availability": "إتاحة الممرضين",
  "/admin/nurses": "الممرضين", "/admin/partners": "الشركاء والعمولات", "/admin/finance": "المالية", "/admin/pricing": "الأسعار والخدمات",
  "/admin/promos": "أكواد الخصم", "/admin/team": "فريق الإدارة", "/admin/activity": "سجل النشاط",
  "/admin/customers": "العملاء", "/admin/reports": "التقارير", "/admin/roster": "الروستر", "/admin/hiring": "التوظيف", "/admin/reviews": "التقييمات",
  "/admin/marketing": "التسويق", "/admin/supplies": "المستلزمات", "/admin/team-care": "متابعة الفريق",
};
const STATUS: Record<string, string> = { new: "جديد", offered: "اتبعت لممرض", nurse_accepted: "الممرض وافق", confirmed: "اتأكد", in_progress: "شغال", completed: "خلص", cancelled: "اتلغى",
  sent: "اتبعت", accepted: "قال متاح", declined: "اعتذر", expired: "انتهى", withdrawn: "اتسحب", approved: "اتقبل", onboarding: "لسه ماتفعلش", rejected: "اترفض", pending: "بيتراجع", paid: "اتقبض", open: "مفتوح", closed: "اتقفل" };
const DELETED: Record<string, string> = { requests: "طلب", offers: "عرض لممرض", visits: "زيارة", payments: "دفعة", invoices: "فاتورة", payouts: "مستحقات ممرض", complaints: "شكوى",
  customers: "ملف عميل", patients: "ملف مريض", shift_claims: "طلب ممرض ياخد زيارة", services: "خدمة", price_rules: "قاعدة سعر", promo_codes: "كود خصم", partners: "شريك", availability: "إتاحة ممرض", nurses: "ممرض" };
const st = (v: unknown) => tr(STATUS[String(v)] || String(v));

/** Turns a raw database change into one plain sentence */
function describe(e: Entry): string {
  if (e.kind === "view") return tr("فتح صفحة {x}", { x: tr(PAGES[e.action] || e.action) });
  if (e.kind === "login") return tr("دخل على لوحة الإدارة");
  const d = (e.details || {}) as Diff & Record<string, unknown>;
  const ch = (k: string) => (d[k] && typeof d[k] === "object" && "to" in (d[k] as object) ? (d[k] as { to: unknown }).to : undefined);
  const [table, op] = e.action.split(".");
  if (op === "delete") return tr("مسح {x}{x2} نهائي", { x: tr(DELETED[table] || table), x2: table === "requests" && d.code ? ` #${d.code}` : d.full_name ? ` ${d.full_name}` : "" });
  switch (table) {
    case "team": return { add: tr("ضاف {full_name} للإدارة", { full_name: d.full_name }), reset_password: tr("عمل باسورد جديد لـ {full_name}", { full_name: d.full_name }), disable: tr("وقّف حساب {full_name}", { full_name: d.full_name }), enable: tr("رجّع حساب {full_name}", { full_name: d.full_name }) }[op] || e.action;
    case "offers":
      if (op === "insert") return tr("بعت طلب لممرض");
      if (ch("status") === "confirmed") return tr("أكّد على ممرض يتحرك");
      if (ch("status") === "accepted" || ch("status") === "declined") return tr("سجّل رد ممرض بالتليفون: {x}", { x: st(ch("status")) });
      return ch("status") === undefined ? tr("عدّل عرض لممرض") : tr("غيّر حالة عرض لممرض: {x}", { x: st(ch("status")) });
    case "requests":
      if (op === "insert") return tr("عمل طلب جديد{x}", { x: d.code ? ` #${d.code}` : "" });
      if (ch("status") === "cancelled") return tr("لغى طلب");
      if (ch("discount_amount") !== undefined) return tr("عمل خصم {x} ج على طلب", { x: ch("discount_amount") });
      if (ch("admin_note") !== undefined) return tr("كتب ملاحظة على طلب");
      if (ch("status") !== undefined) return tr("غيّر حالة طلب لـ {x}", { x: st(ch("status")) });
      return tr("عدّل طلب");
    case "visits": return op === "insert" ? tr("اتعملت زيارة بعد التأكيد") : ch("status") ? tr("غيّر حالة زيارة لـ {x}", { x: st(ch("status")) }) : tr("عدّل زيارة");
    case "nurses":
      if (op === "insert") return tr("ضاف ممرض: {x}", { x: d.full_name ?? "" });
      if (ch("docs_status") !== undefined) return tr("راجع ورق ممرض: {x}", { x: st(ch("docs_status")) });
      if (ch("status") !== undefined) return tr("غيّر حالة ممرض لـ {x}", { x: st(ch("status")) });
      if (ch("zone_ids") !== undefined) return tr("غيّر مناطق ممرض");
      return tr("عدّل بيانات ممرض");
    case "price_rules": return op === "insert" ? tr("غيّر سعر خدمة لـ {base_price} ج", { base_price: d.base_price }) : tr("عدّل قاعدة سعر");
    case "services": return ch("active") !== undefined ? (ch("active") ? tr("أظهر خدمة للعملاء") : tr("خبّى خدمة من الحجز")) : tr("عدّل خدمة");
    case "settings": return tr("غيّر إعداد {target}: {x}", { target: e.target, x: JSON.stringify(ch("value") ?? d.value ?? "") });
    case "promo_codes": return op === "insert" ? tr("عمل كود خصم {x}", { x: d.code ?? "" }) : tr("عدّل كود خصم");
    case "partners": return op === "insert" ? tr("ضاف شريك {x}", { x: d.name ?? "" }) : tr("عدّل بيانات شريك");
    case "partner_settlements": return tr("سجّل تسوية عمولة شريك");
    case "payouts": return ch("status") === "paid" ? tr("سجّل إن ممرض قبض") : op === "insert" ? tr("اتحسبت مستحقات ممرض") : tr("عدّل مستحقات");
    case "invoices": return ch("paid_amount") !== undefined ? tr("سجّل دفع {x} ج", { x: ch("paid_amount") }) : tr("عدّل فاتورة");
    case "payments": return tr("سجّل دفعة {x} ج", { x: d.amount ?? "" });
    case "complaints": return ch("status") === "closed" ? tr("قفل شكوى") : tr("عدّل شكوى");
    case "customers": return op === "insert" ? tr("سجّل عميل جديد {x}", { x: d.full_name ?? "" }) : tr("عدّل بيانات عميل");
    case "patients": return op === "insert" ? tr("سجّل مريض {x}", { x: d.full_name ?? "" }) : tr("عدّل بيانات مريض");
    case "orientation_sessions": return op === "insert" ? tr("فتح ميعاد أورينتيشن") : ch("cancelled_at") ? tr("لغى ميعاد أورينتيشن") : tr("عدّل ميعاد أورينتيشن");
    case "availability": return tr("عدّل إتاحة ممرض");
    case "profiles": return tr("عدّل حساب");
    default: return e.action;
  }
}

export default function ActivityLog() {
  const { t } = useT();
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
        <div><h1>{t("سجل النشاط")}</h1><div className="muted small">{t("كل صفحة اتفتحت وكل تغيير اتعمل في لوحة الإدارة، مين عمله وإمتى. بيظهر ليك انت بس.")}</div></div>
        <button className="btn" onClick={load}>{t("تحديث")}</button>
      </div>
      <div className="card card-pad row" style={{ marginBottom: 12, alignItems: "flex-end" }}>
        <div className="field" style={{ minWidth: 180 }}><label>{t("الشخص")}</label>
          <select className="select" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">{t("الكل")}</option>
            {people.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
            {who && !people.some(([id]) => id === who) && <option value={who}>{t("المختار")}</option>}
          </select></div>
        <div className="field"><label>{t("النوع##type")}</label>
          <div className="row">
            {([["", t("الكل")], ["action", t("تغييرات")], ["view", t("صفحات")], ["login", t("دخول")]] as const).map(([k, l]) => (
              <button key={k} className={"btn btn-sm" + (kind === k ? " btn-primary" : "")} onClick={() => setKind(k)}>{l}</button>
            ))}
          </div></div>
        <div className="field"><label>{t("اليوم")}</label><input className="input" type="date" value={day} onChange={(e) => setDay(e.target.value)} /></div>
      </div>
      <div className="card" style={{ overflowX: "auto" }}>
        <table className="table">
          <thead><tr><th>{t("الوقت")}</th><th>{t("مين")}</th><th>{t("عمل إيه")}</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={4} className="empty">{t("لسه مفيش نشاط متسجل")}</td></tr>}
            {rows.map((r) => (
              <Fragment key={r.id}>
                <tr>
                  <td className="small" style={{ whiteSpace: "nowrap" }}>{dateTime(r.at)}</td>
                  <td><b>{r.actor_name || "—"}</b></td>
                  <td>
                    <span className={"chip " + (r.kind === "action" ? "chip-brand" : r.kind === "login" ? "chip-success" : "")} style={{ marginInlineEnd: 6 }}>
                      {r.kind === "action" ? t("تغيير") : r.kind === "login" ? t("دخول") : t("صفحة")}
                    </span>
                    {describe(r)}
                  </td>
                  <td>{r.kind === "action" && r.details && <button className="btn btn-sm btn-ghost" onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? t("إخفاء") : t("التفاصيل")}</button>}</td>
                </tr>
                {open === r.id && (
                  <tr><td colSpan={4}><pre className="ltr small" style={{ whiteSpace: "pre-wrap", margin: 0, background: "var(--surface)", padding: 10, borderRadius: 8 }}>{JSON.stringify(r.details, null, 2)}</pre></td></tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length >= limit && <button className="btn" style={{ marginTop: 10 }} onClick={() => setLimit(limit + 200)}>{t("اعرض أقدم")}</button>}
    </>
  );
}
