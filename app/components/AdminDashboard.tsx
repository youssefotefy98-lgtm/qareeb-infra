"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase/client";
import { dateTime, errorText, money } from "@/lib/format";

type Stats = Record<string, number | null>;
type Rating = { id: string; stars: number; comment: string | null; created_at: string; visits: { nurses: { full_name: string } | null; requests: { code: number } | null } | null };
type Complaint = { id: string; body: string; status: string; created_at: string; customers: { full_name: string; phone: string } | null };

export default function AdminDashboard() {
  const supabase = supabaseBrowser();
  const [s, setS] = useState<Stats | null>(null);
  const [ratings, setRatings] = useState<Rating[]>([]);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [d, r, c] = await Promise.all([
      supabase.rpc("admin_dashboard"),
      supabase.from("ratings").select("id, stars, comment, created_at, visits(nurses(full_name), requests(code))").order("created_at", { ascending: false }).limit(6),
      supabase.from("complaints").select("id, body, status, created_at, customers(full_name, phone)").neq("status", "closed").order("created_at", { ascending: false }),
    ]);
    if (d.error) setError(errorText(d.error)); else setS(d.data as Stats);
    setRatings((r.data as unknown as Rating[]) || []);
    setComplaints((c.data as unknown as Complaint[]) || []);
  }, [supabase]);

  useEffect(() => { load(); const id = setInterval(load, 60000); return () => clearInterval(id); }, [load]);

  async function closeComplaint(id: string) {
    await supabase.from("complaints").update({ status: "closed" }).eq("id", id);
    load();
  }

  const n = (k: string) => Number(s?.[k] ?? 0);
  const today = new Date().toLocaleDateString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", weekday: "long", day: "numeric", month: "long" });

  return (
    <>
      <div className="page-head">
        <div><h1>صباح الخير 👋</h1><div className="muted small">{today}</div></div>
        <Link className="btn btn-primary" href="/admin/requests">الطلبات</Link>
      </div>
      {error && <div className="alert alert-danger">{error}</div>}

      {n("payments_pending") > 0 && (
        <Link href="/admin/requests" className="alert alert-warning" style={{ display: "block", marginBottom: 12, color: "inherit" }}>
          💳 فيه <b>{n("payments_pending")}</b> تحويل من العملاء مستني تأكيدك. افتح الطلبات ← تبويب «تحويلات».
        </Link>
      )}
      {(n("need_action") > 0 || complaints.length > 0) && (
        <div className="alert alert-warning" style={{ marginBottom: 14 }}>
          {n("need_action") > 0 && <>عندك <b>{n("need_action")}</b> طلب محتاج منك قرار (اختيار ممرض أو تأكيد). </>}
          {complaints.length > 0 && <>وفيه <b>{complaints.length}</b> شكوى مفتوحة.</>}
        </div>
      )}

      <h2 className="section-title">النهارده</h2>
      <div className="grid-3 stats-4" style={{ gridTemplateColumns: "repeat(4, minmax(0,1fr))", marginBottom: 16 }}>
        <div className="card stat"><span className="muted small">طلبات جديدة النهارده</span><b>{n("today_requests")}</b></div>
        <div className="card stat"><span className="muted small">زيارات النهارده</span><b>{n("today_visits")}</b></div>
        <div className="card stat"><span className="muted small">شغالين دلوقتي</span><b>{n("active_now")}</b></div>
        <div className="card stat"><span className="muted small">ممرضين متاحين النهارده</span><b>{n("nurses_available_today")} <span className="small muted">من {n("nurses_active")}</span></b></div>
      </div>

      <h2 className="section-title">الشهر ده</h2>
      <div className="grid-3 stats-4" style={{ gridTemplateColumns: "repeat(4, minmax(0,1fr))", marginBottom: 16 }}>
        <div className="card stat"><span className="muted small">زيارات خلصت</span><b>{n("month_completed")}</b></div>
        <div className="card stat"><span className="muted small">الإيراد</span><b>{money(n("month_revenue"))}</b></div>
        <div className="card stat"><span className="muted small">صافي قريب</span><b style={{ color: "var(--brand-deep)" }}>{money(n("month_company"))}</b></div>
        <div className="card stat"><span className="muted small">تقييم العملاء</span><b>{s?.rating_avg ? `⭐ ${s.rating_avg}` : "—"}</b></div>
      </div>

      <h2 className="section-title">فلوس مستحقة</h2>
      <div className="grid-3" style={{ marginBottom: 16 }}>
        <Link href="/admin/finance" className="card stat" style={{ color: "inherit" }}><span className="muted small">لسه ماتحصّلش من العملاء</span><b>{money(n("unpaid_invoices"))}</b></Link>
        <Link href="/admin/finance" className="card stat" style={{ color: "inherit" }}><span className="muted small">مستحقات الممرضين</span><b>{money(n("payouts_open"))}</b></Link>
        <Link href="/admin/partners" className="card stat" style={{ color: "inherit" }}><span className="muted small">عمولات الشركاء</span><b>{money(n("commissions_owed"))}</b></Link>
      </div>

      <div className="grid-2">
        <div className="card card-pad">
          <h2 style={{ marginBottom: 10 }}>الشكاوى المفتوحة</h2>
          {complaints.length === 0 ? <div className="muted">مفيش شكاوى 🎉</div> : complaints.map((c) => (
            <div key={c.id} className="row-between" style={{ padding: "10px 0", borderBottom: "1px solid var(--border)", alignItems: "flex-start" }}>
              <div>
                <div>{c.body}</div>
                <div className="small muted">{c.customers?.full_name} · <a className="ltr" href={`tel:${c.customers?.phone}`}>{c.customers?.phone}</a> · {dateTime(c.created_at)}</div>
              </div>
              <button className="btn btn-sm" onClick={() => closeComplaint(c.id)}>اتحلت</button>
            </div>
          ))}
        </div>
        <div className="card card-pad">
          <h2 style={{ marginBottom: 10 }}>آخر التقييمات</h2>
          {ratings.length === 0 ? <div className="muted">لسه مفيش تقييمات</div> : ratings.map((r) => (
            <div key={r.id} style={{ padding: "8px 0", borderBottom: "1px solid var(--border)" }}>
              <div className="row-between"><b>{r.visits?.nurses?.full_name}</b><span style={{ color: "#F5A623" }}>{"★".repeat(r.stars)}<span style={{ color: "var(--border)" }}>{"★".repeat(5 - r.stars)}</span></span></div>
              {r.comment && <div className="small">{r.comment}</div>}
              <div className="small muted">طلب #{r.visits?.requests?.code} · {dateTime(r.created_at)}</div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
