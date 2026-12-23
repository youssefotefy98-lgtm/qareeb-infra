"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { CATEGORY_LABEL, errorText } from "@/lib/format";
import DocsReview from "@/components/DocsReview";
import { DOCS_STATUS } from "@/components/nurse/NurseDocs";

type Nurse = {
  id: string; code: number; full_name: string; phone: string; gender: string | null; category: string;
  status: string; zone_ids: number[]; points: number; docs_status: string; rating_avg: number | null; profile_id: string | null;
};
type Zone = { id: number; name_ar: string };
type Creds = { name: string; phone: string; password: string };

const STATUS: Record<string, string> = {
  onboarding: "تحت التجربة", approved: "شغال", due_payment: "عليه مستحقات", banned: "موقوف", removed: "مشال",
};

export default function NursesBoard() {
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Nurse[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);
  const [creds, setCreds] = useState<Creds | null>(null);
  const [f, setF] = useState({ full_name: "", phone: "", gender: "female", category: "technician", zone_ids: [] as number[], location: "" });

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("nurses")
      .select("id, code, full_name, phone, gender, category, status, zone_ids, points, rating_avg, profile_id, docs_status").order("code");
    if (error) setMsg({ kind: "danger", text: errorText(error) });
    setRows((data as Nurse[]) || []);
  }, [supabase]);

  useEffect(() => {
    load();
    supabase.from("zones").select("id, name_ar").eq("active", true).order("id").then(({ data }: { data: Zone[] | null }) => setZones(data || []));
  }, [supabase, load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    // "30.1201, 31.6102" pasted from Google Maps (long-press on the nurse's home)
    const m = f.location.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
    const res = await fetch("/api/admin/nurses", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...f, home_lat: m ? Number(m[1]) : null, home_lng: m ? Number(m[2]) : null }),
    });
    const out = await res.json();
    setBusy(false);
    if (!res.ok) { setMsg({ kind: "danger", text: out.error || "حصل خطأ" }); return; }
    setCreds({ name: f.full_name, phone: out.phone, password: out.password });
    setF({ full_name: "", phone: "", gender: "female", category: "technician", zone_ids: [], location: "" });
    setShowAdd(false);
    load();
  }

  async function resetPassword(n: Nurse) {
    if (!confirm(`هنعمل باسورد جديد لـ ${n.full_name}، والقديم هيبطل. تمام؟`)) return;
    setBusy(true); setMsg(null);
    const res = await fetch("/api/admin/nurses", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nurse_id: n.id }) });
    const out = await res.json();
    setBusy(false);
    if (!res.ok) setMsg({ kind: "danger", text: out.error || "حصل خطأ" });
    else setCreds({ name: n.full_name, phone: out.phone, password: out.password });
  }

  async function setStatus(n: Nurse, status: string) {
    const { error } = await supabase.from("nurses").update({ status }).eq("id", n.id);
    if (error) setMsg({ kind: "danger", text: errorText(error) }); else load();
  }

  async function setZones2(n: Nurse, id: number) {
    const next = n.zone_ids.includes(id) ? n.zone_ids.filter((z) => z !== id) : [...n.zone_ids, id];
    const { error } = await supabase.from("nurses").update({ zone_ids: next }).eq("id", n.id);
    if (error) setMsg({ kind: "danger", text: errorText(error) }); else load();
  }

  const appUrl = typeof window !== "undefined" ? window.location.origin : "";
  const waText = (c: Creds) =>
    `أهلاً ${c.name} 👋\nده حسابك في تطبيق قريب:\n${appUrl}/login\nرقم الموبايل: ${c.phone}\nالباسورد: ${c.password}\n\nافتح اللينك من الموبايل، وادخل، وبعدين اختار "إضافة للشاشة الرئيسية" وشغّل الإشعارات عشان توصلك الطلبات.`;
  const waLink = (c: Creds) => `https://wa.me/2${c.phone}?text=${encodeURIComponent(waText(c))}`;

  const pendingDocs = rows.filter((n) => n.docs_status === "pending").length;
  return (
    <>
      {reviewing && <DocsReview nurseId={reviewing} onClose={() => setReviewing(null)} onDone={load} />}
      <div className="page-head">
        <div>
          <h1>الممرضين</h1>
          <div className="muted small">كل ممرض بيدخل التطبيق برقم موبايله وباسورد إنت بتديهوله.</div>
        </div>
        <button className="btn btn-primary" onClick={() => setShowAdd((v) => !v)}>+ ممرض جديد</button>
      </div>
      {msg && <div className={"alert alert-" + msg.kind} style={{ marginBottom: 12 }}>{msg.text}</div>}
      {pendingDocs > 0 && <div className="alert alert-warning" style={{ marginBottom: 12 }}>فيه <b>{pendingDocs}</b> ممرض مستني مراجعة ورقه. مش هتقدر تبعتلهم طلبات قبل ما توافق.</div>}

      {creds && (
        <div className="card card-pad stack" style={{ marginBottom: 16, borderColor: "var(--brand)" }}>
          <h2>حساب {creds.name} جاهز</h2>
          <div className="alert alert-info">
            رقم الموبايل: <b className="ltr">{creds.phone}</b> · الباسورد: <b className="ltr">{creds.password}</b>
            <div className="small">الباسورد ده بيظهر مرة واحدة بس. ابعته للممرض دلوقتي.</div>
          </div>
          <div className="row">
            <a className="btn btn-primary" href={waLink(creds)} target="_blank" rel="noreferrer">ابعتهوله على واتساب</a>
            <button className="btn" onClick={() => navigator.clipboard.writeText(waText(creds))}>انسخ الرسالة</button>
            <button className="btn btn-ghost" onClick={() => setCreds(null)}>تمام</button>
          </div>
        </div>
      )}

      {showAdd && (
        <form className="card card-pad stack" style={{ marginBottom: 16 }} onSubmit={add}>
          <h2>ممرض جديد</h2>
          <div className="grid-3">
            <div className="field"><label>الاسم</label>
              <input className="input" required value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></div>
            <div className="field"><label>الموبايل</label>
              <input className="input" inputMode="tel" required value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="01xxxxxxxxx" /></div>
            <div className="field"><label>النوع</label>
              <select className="select" value={f.gender} onChange={(e) => setF({ ...f, gender: e.target.value })}>
                <option value="female">ممرضة</option><option value="male">ممرض</option>
              </select></div>
          </div>
          <div className="grid-2">
            <div className="field"><label>الفئة</label>
              <select className="select" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
                <option value="specialist">أخصائي (غيار جروح، قسطرة، وكل حاجة)</option>
                <option value="technician">فني (حقن، كانيولا، شيفتات تمريض)</option>
                <option value="aide">مساعد تمريض</option>
              </select></div>
            <div className="field"><label>مكان السكن (من جوجل ماب، اختياري)</label>
              <input className="input ltr" style={{ display: "block" }} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="30.1201, 31.6102" />
              <span className="small muted">بيستخدم عشان نرشّح الأقرب للمريض</span></div>
          </div>
          <div className="field"><label>المناطق اللي بيشتغل فيها</label>
            <div className="row">
              {zones.map((z) => (
                <label key={z.id} className="check chip" style={{ padding: "6px 12px" }}>
                  <input type="checkbox" checked={f.zone_ids.includes(z.id)}
                    onChange={() => setF({ ...f, zone_ids: f.zone_ids.includes(z.id) ? f.zone_ids.filter((x) => x !== z.id) : [...f.zone_ids, z.id] })} />
                  {z.name_ar}
                </label>
              ))}
            </div></div>
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="btn" onClick={() => setShowAdd(false)}>إلغاء</button>
            <button className="btn btn-primary" disabled={busy || f.zone_ids.length === 0}>{busy ? "بيعمل الحساب..." : "اعمل الحساب"}</button>
          </div>
        </form>
      )}

      <div className="card" style={{ overflowX: "auto" }}>
        <table className="table">
          <thead><tr><th>#</th><th>الاسم</th><th>الموبايل</th><th>الفئة</th><th>المناطق</th><th>النقاط</th><th>الورق</th><th>الحالة</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={9} className="empty">لسه مفيش ممرضين</td></tr>}
            {rows.map((n) => (
              <tr key={n.id} style={{ opacity: n.status === "approved" ? 1 : 0.6 }}>
                <td className="muted">{n.code}</td>
                <td><b>{n.full_name}</b>{n.rating_avg && <div className="small muted">⭐ {n.rating_avg}</div>}</td>
                <td><a className="ltr" href={`tel:${n.phone}`}>{n.phone}</a></td>
                <td>{CATEGORY_LABEL[n.category]}</td>
                <td>
                  <div className="row" style={{ gap: 4 }}>
                    {zones.map((z) => (
                      <button key={z.id} className={"chip" + (n.zone_ids.includes(z.id) ? " chip-brand" : "")} style={{ cursor: "pointer" }}
                        onClick={() => setZones2(n, z.id)}>{z.name_ar}</button>
                    ))}
                  </div>
                </td>
                <td>{n.points}</td>
                <td><button className={"chip " + (DOCS_STATUS[n.docs_status]?.chip || "")} style={{ cursor: "pointer" }} onClick={() => setReviewing(n.id)}>
                  {{ missing: "مترفعش", pending: "راجعه ←", approved: "متراجع ✓", rejected: "مرفوض" }[n.docs_status] || n.docs_status}
                </button></td>
                <td>
                  <select className="select" style={{ minHeight: 34, width: 130 }} value={n.status} onChange={(e) => setStatus(n, e.target.value)}>
                    {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </td>
                <td>{n.profile_id && <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => resetPassword(n)}>باسورد جديد</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
