"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase/client";
import { CATEGORY_LABEL, errorText, waLink as chatLink } from "@/lib/format";
import { VISIT_LABEL, todayCairo, whenText } from "@/lib/admin";
import Icon from "@/components/admin/icons";
import { useQueue } from "@/components/admin/QueueContext";
import DocsReview from "@/components/DocsReview";

type Nurse = {
  id: string; code: number; full_name: string; phone: string; gender: string | null; category: string;
  status: string; zone_ids: number[]; points: number; docs_status: string; rating_avg: number | null; profile_id: string | null; license_expires_on: string | null;
};
type Upcoming = { id: string; status: string; starts_at: string; requests: { id: string; code: number; services: { name_ar: string } | null; patients: { full_name: string } | null } | null };
type Zone = { id: number; name_ar: string };
type Creds = { name: string; phone: string; password: string };

const STATUS: Record<string, string> = {
  onboarding: "لسه مااتفعلش", approved: "شغال", due_payment: "عليه مستحقات", banned: "موقوف", removed: "مشال",
};

const DOCS: Record<string, string> = { missing: "ورقه لسه مترفعش", pending: "ورقه مستني مراجعة", approved: "ورقه متراجع", rejected: "ورقه مرفوض" };
// one filter answers one question: who can take work, whose papers wait on us, who is stopped
const FILTERS: { key: string; label: string; test: (n: Nurse) => boolean }[] = [
  { key: "all", label: "الكل", test: (n) => n.status !== "removed" },
  { key: "ready", label: "جاهزين للشغل", test: (n) => n.status === "approved" && n.docs_status === "approved" },
  { key: "docs", label: "ورقهم مستني مراجعة", test: (n) => n.docs_status === "pending" && !["banned", "removed"].includes(n.status) },
  { key: "onboarding", label: "لسه مااتفعلوش", test: (n) => n.status === "onboarding" },
  { key: "stopped", label: "موقوفين", test: (n) => ["banned", "due_payment", "removed"].includes(n.status) },
];

export default function NursesBoard() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const params = useSearchParams();
  const { reload } = useQueue();
  const [q, setQ] = useState(params.get("q") || "");
  const [filter, setFilter] = useState("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [today, setToday] = useState<Set<string>>(new Set());
  const [rows, setRows] = useState<Nurse[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState<string | null>(params.get("docs"));
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);
  const [creds, setCreds] = useState<Creds | null>(null);
  const [f, setF] = useState({ full_name: "", phone: "", gender: "female", category: "technician", zone_ids: [] as number[], location: "" });

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("nurses")
      .select("id, code, full_name, phone, gender, category, status, zone_ids, points, rating_avg, profile_id, docs_status, license_expires_on").order("code");
    if (error) setMsg({ kind: "danger", text: errorText(error) });
    setRows((data as Nurse[]) || []);
  }, [supabase]);

  // arriving from search or the home page while this page is already open
  useEffect(() => { const d = params.get("docs"), t = params.get("q"); if (d) setReviewing(d); if (t) { setQ(t); setFilter("all"); } }, [params]);
  useEffect(() => {
    load();
    supabase.from("availability").select("nurse_id").eq("day", todayCairo()).or("quick.eq.true,shift_12.eq.true,shift_24.eq.true")
      .then(({ data }: { data: { nurse_id: string }[] | null }) => setToday(new Set((data || []).map((x) => x.nurse_id))));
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

  const digits = q.replace(/[^0-9]/g, "");
  const match = (n: Nurse) => !q.trim() || n.full_name.includes(q.trim()) || (digits.length > 2 && n.phone.includes(digits));
  const list = rows.filter((n) => FILTERS.find((f) => f.key === filter)!.test(n) && match(n));
  const opened = rows.find((n) => n.id === openId) || null;
  return (
    <>
      {reviewing && <DocsReview nurseId={reviewing} onClose={() => { setReviewing(null); if (params.get("docs")) router.replace("/admin/nurses", { scroll: false }); }} onDone={() => { load(); reload(); }} />}
      <div className="page-head">
        <h1>الممرضين</h1>
        <div className="row a-head-tools">
          <div className="a-filter"><Icon name="search" size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="الاسم أو الموبايل" aria-label="دوّر على ممرض" /></div>
          <button className="btn btn-primary" onClick={() => setShowAdd((v) => !v)}><Icon name="plus" size={16} />ممرض جديد</button>
        </div>
      </div>
      {msg && <div className={"alert alert-" + msg.kind} style={{ marginBottom: 12 }}>{msg.text}</div>}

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

      <div className="a-toolbar"><div className="a-pills">
        {FILTERS.map((f) => { const n = rows.filter(f.test).length; return (n > 0 || f.key === "all" || f.key === filter) && <button key={f.key} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>{f.label} <b>{n}</b></button>; })}
      </div></div>
      <div className="a-rows">
        {list.length === 0 && <div className="card empty">{rows.length ? "مفيش ممرض بالمواصفات دي" : "لسه مفيش ممرضين"}</div>}
        {list.map((n) => (
          <button key={n.id} className={"a-row" + (n.id === openId ? " selected" : "")} onClick={() => setOpenId(n.id)}>
            <span><b>{n.full_name}</b><small>{CATEGORY_LABEL[n.category]} · <bdi className="ltr">{n.phone}</bdi></small></span>
            <span><small>{zones.filter((z) => n.zone_ids.includes(z.id)).map((z) => z.name_ar).join("، ") || "من غير مناطق"}</small><small>{n.points} نقطة{n.rating_avg ? ` · تقييم ${n.rating_avg}` : ""}</small></span>
            <span className="a-row-end">
              {n.docs_status !== "approved" && <i className={"chip " + (n.docs_status === "pending" ? "chip-warning" : "chip-danger")}>{DOCS[n.docs_status]}</i>}
              {n.status !== "approved" ? <i className="chip">{STATUS[n.status]}</i> : n.docs_status === "approved" && <i className={"chip" + (today.has(n.id) ? " chip-success" : "")}>{today.has(n.id) ? "متاح النهارده" : "مش متاح النهارده"}</i>}
            </span>
          </button>
        ))}
      </div>
      {opened && <NurseDrawer n={opened} zones={zones} busy={busy} onClose={() => setOpenId(null)} onDocs={() => setReviewing(opened.id)}
        onPassword={() => { setOpenId(null); resetPassword(opened); }} onStatus={(v) => setStatus(opened, v)} onZone={(z) => setZones2(opened, z)} />}
    </>
  );
}

function NurseDrawer({ n, zones, busy, onClose, onDocs, onPassword, onStatus, onZone }: {
  n: Nurse; zones: Zone[]; busy: boolean; onClose: () => void; onDocs: () => void; onPassword: () => void; onStatus: (v: string) => void; onZone: (id: number) => void;
}) {
  const supabase = supabaseBrowser();
  const [next, setNext] = useState<Upcoming[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    supabase.from("visits").select("id, status, starts_at, requests(id, code, services(name_ar), patients(full_name))").eq("nurse_id", n.id)
      .in("status", ["scheduled", "confirmed", "on_the_way", "arrived", "started"]).order("starts_at").limit(10)
      .then(({ data, error }: { data: unknown; error: unknown }) => { if (error) setError(errorText(error)); setNext((data as Upcoming[]) || []); });
  }, [supabase, n.id]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".a-search, .backdrop")) onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="a-drawer-back" onClick={onClose}>
      <aside className="a-drawer" role="dialog" aria-modal="true" aria-label={n.full_name} onClick={(e) => e.stopPropagation()}>
        <header className="a-drawer-head">
          <div><h2>{n.full_name}</h2><div className="muted">{CATEGORY_LABEL[n.category]} · كود {n.code} · {n.points} نقطة{n.rating_avg ? ` · تقييم ${n.rating_avg}` : ""}</div></div>
          <button className="a-icon-btn" onClick={onClose} aria-label="قفل"><Icon name="close" /></button>
        </header>
        <div className="a-drawer-body">
          {n.docs_status !== "approved" && <section className="a-next"><h3>{DOCS[n.docs_status]}</h3><p>مش هياخد طلبات قبل ما توافق على ورقه.</p><button className={"btn" + (n.docs_status === "pending" ? " btn-primary" : "")} onClick={onDocs}>{n.docs_status === "pending" ? "راجع الورق" : "افتح الورق"}</button></section>}
          <div className="row">
            <a className="btn" href={`tel:${n.phone}`}><Icon name="phone" size={16} />كلمه</a>
            <a className="btn" href={chatLink(n.phone) || "#"} target="_blank" rel="noreferrer"><Icon name="chat" size={16} />واتساب</a>
            {n.docs_status === "approved" && <button className="btn" onClick={onDocs}>الورق</button>}
          </div>
          <section><h3 className="section-title">زياراته الجاية</h3>
            {error && <div className="alert alert-danger">{error}</div>}
            {next?.length === 0 && !error && <div className="muted">مفيش زيارات عليه دلوقتي.</div>}
            {next?.map((v) => (
              <Link key={v.id} className="a-session" href={`/admin/requests?r=${v.requests?.id}`}>
                <span><b>{whenText(v.starts_at)}</b><span className="muted">{v.requests?.patients?.full_name} · {v.requests?.services?.name_ar}</span></span><span className="chip">{VISIT_LABEL[v.status]}</span>
              </Link>
            ))}</section>
          <section><h3 className="section-title">المناطق اللي بيشتغل فيها</h3>
            <div className="a-pills" style={{ flexWrap: "wrap" }}>{zones.map((z) => <button key={z.id} aria-pressed={n.zone_ids.includes(z.id)} onClick={() => onZone(z.id)}>{z.name_ar}</button>)}</div></section>
          <div className="field"><label htmlFor="nurse-status">الحالة</label>
            <select id="nurse-status" className="select" value={n.status} onChange={(e) => onStatus(e.target.value)}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          {n.license_expires_on && <div className="muted">الترخيص بينتهي {n.license_expires_on}</div>}
          {n.profile_id && <button className="btn btn-sm a-cancel" disabled={busy} onClick={onPassword}>اعمله باسورد جديد</button>}
        </div>
      </aside>
    </div>
  );
}
