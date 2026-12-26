"use client";

import IdPhotoSwitch from "./IdPhotoSwitch";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { SOURCE_LABEL, STATUS_CHIP, STATUS_LABEL, dateTime, errorText, money, waLink, type RequestStatus } from "@/lib/format";
import { ago, whenText } from "@/lib/admin";
import NewRequestModal from "@/components/NewRequestModal";
import Icon from "@/components/admin/icons";
import { useQueue } from "@/components/admin/QueueContext";

type Row = {
  id: string; full_name: string; phone: string; source: string | null; created_at: string; partner: string | null; requests: number;
  completed: number; open: number; paid: number; owes: number; last_request: string | null; complaints: number;
};
type Detail = {
  id: string; full_name: string; phone: string; source: string | null; created_at: string;
  patients: { id: string; full_name: string; age: number | null; diagnosis: string | null; allergies: string | null; address: string }[];
  requests: { id: string; code: number; status: RequestStatus; scheduled_at: string; total: number | null; paid_amount: number; patients: { full_name: string } | null; services: { name_ar: string } | null }[];
  complaints: { id: string; body: string; status: string; created_at: string }[];
};
const FILTERS = [{ key: "all", label: "الكل" }, { key: "open", label: "عندهم طلب شغال" }, { key: "repeat", label: "رجعوا تاني" }, { key: "owes", label: "عليهم فلوس" }, { key: "complaints", label: "شكاوى مفتوحة" }];
const PAGE = 50;
const source = (s: string | null) => (s === "bot" ? "البوت" : (s && SOURCE_LABEL[s]) || "—");

/** Every family we served: what they asked for, what they paid, and what went wrong */
export default function CustomersBoard() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const params = useSearchParams();
  const openId = params.get("c");
  const wanted = params.get("f");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState(FILTERS.some((f) => f.key === wanted) ? wanted! : "all");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(PAGE);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_customers", { p_q: q || null, p_filter: filter, p_limit: limit });
    if (error) { setError(errorText(error)); return; }
    const d = data as { total: number; rows: Row[] };
    setRows(d.rows); setTotal(d.total); setError("");
  }, [supabase, q, filter, limit]);
  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);

  const show = (id: string | null) => router.replace(id ? `/admin/customers?c=${id}` : "/admin/customers", { scroll: false });

  return (
    <>
      <div className="page-head">
        <h1>العملاء</h1>
        <div className="a-filter"><Icon name="search" size={16} /><input value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} placeholder="الاسم أو الموبايل" aria-label="دوّر على عميل" /></div>
      </div>
      <div className="a-toolbar"><div className="a-pills">
        {FILTERS.map((f) => <button key={f.key} aria-pressed={filter === f.key} onClick={() => { setFilter(f.key); setLimit(PAGE); }}>{f.label}</button>)}
      </div>{rows && <span className="muted small">{total} عميل</span>}</div>
      <IdPhotoSwitch />
      {error && <div className="alert alert-danger" style={{ marginBottom: 12 }}>{error}</div>}
      {!rows && !error && <div className="card empty">بيحمّل...</div>}
      {rows && (
        <div className="a-rows">
          {rows.length === 0 && <div className="card empty">{q || filter !== "all" ? "مفيش عملاء بالمواصفات دي" : "لسه مفيش عملاء. أول ما حد يحجز هيظهر هنا."}</div>}
          {rows.map((c) => (
            <button key={c.id} className={"a-row" + (c.id === openId ? " selected" : "")} onClick={() => show(c.id)}>
              <span><b>{c.full_name}</b><small><bdi className="ltr">{c.phone}</bdi>{c.partner ? ` · ${c.partner}` : ""}</small></span>
              <span><small>{c.requests === 0 ? "مفيش طلبات" : `${c.requests} طلب، ${c.completed} خلص`}</small><small>{c.last_request ? `آخر طلب ${ago(c.last_request)}` : `مسجل ${ago(c.created_at)}`}</small></span>
              <span className="a-row-end">
                {c.complaints > 0 ? <i className="chip chip-danger">شكوى</i> : Number(c.owes) > 0 ? <i className="chip chip-warning">عليه {money(c.owes)}</i> : c.open > 0 ? <i className="chip chip-brand">طلب شغال</i> : null}
                <b>{money(c.paid)}</b>
              </span>
            </button>
          ))}
          {rows.length < total && <button className="a-link" onClick={() => setLimit(limit + PAGE)}>اعرض كمان</button>}
        </div>
      )}
      {openId && <CustomerDrawer key={openId} id={openId} onClose={() => show(null)} onChanged={load} />}
    </>
  );
}

function CustomerDrawer({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const { reload } = useQueue();
  const [c, setC] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("customers")
      .select("id, full_name, phone, source, created_at, patients(id, full_name, age, diagnosis, allergies, address), requests(id, code, status, scheduled_at, total, paid_amount, patients(full_name), services(name_ar)), complaints(id, body, status, created_at)")
      .eq("id", id).maybeSingle();
    if (error) setError(errorText(error)); else if (!data) setError("مش لاقيين العميل ده"); else setC(data as unknown as Detail);
  }, [supabase, id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !adding && !document.querySelector(".a-search")) onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose, adding]);

  async function closeComplaint(k: string) {
    const { error } = await supabase.from("complaints").update({ status: "closed" }).eq("id", k);
    if (error) setError(errorText(error)); else { load(); reload(); onChanged(); }
  }
  const reqs = [...(c?.requests || [])].sort((a, b) => b.scheduled_at.localeCompare(a.scheduled_at));
  const complaints = [...(c?.complaints || [])].sort((a, b) => b.created_at.localeCompare(a.created_at));

  return (
    <div className="a-drawer-back" onClick={onClose}>
      <aside className="a-drawer" role="dialog" aria-modal="true" aria-label={c?.full_name || "عميل"} onClick={(e) => e.stopPropagation()}>
        <header className="a-drawer-head">
          <div><h2>{c?.full_name || "..."}</h2>{c && <div className="muted"><bdi className="ltr">{c.phone}</bdi> · جه من {source(c.source)} · مسجل {ago(c.created_at)}</div>}</div>
          <button className="a-icon-btn" onClick={onClose} aria-label="قفل"><Icon name="close" /></button>
        </header>
        <div className="a-drawer-body">
          {error && <div className="alert alert-danger">{error}</div>}
          {c && <>
            <div className="row">
              <button className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" size={16} />طلب جديد ليه</button>
              <a className="btn" href={`tel:${c.phone}`}><Icon name="phone" size={16} />كلمه</a>
              <a className="btn" href={waLink(c.phone) || "#"} target="_blank" rel="noreferrer"><Icon name="chat" size={16} />واتساب</a>
            </div>
            {complaints.length > 0 && <section><h3 className="section-title">الشكاوى</h3>
              {complaints.map((k) => (
                <div key={k.id} className="a-person"><div><span>{k.body}</span><span className="muted small">{dateTime(k.created_at)}</span></div>
                  {k.status === "closed" ? <span className="chip">اتحلت</span> : <button className="btn btn-sm" onClick={() => closeComplaint(k.id)}>اتحلت</button>}</div>
              ))}</section>}
            <section><h3 className="section-title">الطلبات ({reqs.length})</h3>
              {reqs.length === 0 && <div className="muted">لسه ماطلبش حاجة.</div>}
              {reqs.map((r) => (
                <Link key={r.id} className="a-session" href={`/admin/requests?r=${r.id}`}>
                  <span><b>#{r.code}</b>{r.services?.name_ar}<span className="muted">{r.patients?.full_name} · {whenText(r.scheduled_at)} · {money(r.total)}</span></span>
                  <span className={"chip " + STATUS_CHIP[r.status]}>{STATUS_LABEL[r.status]}</span>
                </Link>
              ))}</section>
            <section><h3 className="section-title">المرضى</h3>
              {c.patients.map((p) => (
                <div key={p.id} className="a-person"><div><b>{p.full_name}{p.age ? `، ${p.age} سنة` : ""}</b><span className="muted small">{[p.diagnosis, p.address].filter(Boolean).join(" · ")}</span>
                  {p.allergies && <span className="small a-bad">حساسية: {p.allergies}</span>}</div></div>
              ))}</section>
          </>}
        </div>
      </aside>
      {adding && c && <div onClick={(e) => e.stopPropagation()}><NewRequestModal phone={c.phone} onClose={() => setAdding(false)} onCreated={(rid) => router.push(`/admin/requests?r=${rid}`)} /></div>}
    </div>
  );
}
