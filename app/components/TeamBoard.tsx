"use client";

import { useCallback, useEffect, useState } from "react";
import { dateTime } from "@/lib/format";
import { BRAND, ADMIN_URL } from "@/lib/site";

type Member = { id: string; full_name: string; email: string | null; phone: string | null; role: string; is_owner: boolean;
  last_sign_in: string | null; last_activity: string | null; disabled: boolean };

export default function TeamBoard() {
  const [staff, setStaff] = useState<Member[]>([]);
  const [form, setForm] = useState({ full_name: "", email: "", phone: "", role: "admin" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);
  const [creds, setCreds] = useState<{ email: string; password: string } | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/admin/staff");
    const j = await r.json();
    if (r.ok) setStaff(j.staff); else setMsg({ kind: "danger", text: j.error });
  }, []);
  useEffect(() => { load(); }, [load]);

  async function call(method: "POST" | "PATCH", body: object, ok: string) {
    setBusy(true); setMsg(null); setCreds(null);
    const r = await fetch("/api/admin/staff", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json();
    setBusy(false);
    if (!r.ok) { setMsg({ kind: "danger", text: j.error }); return false; }
    if (j.password) setCreds({ email: j.email, password: j.password });
    setMsg({ kind: "success", text: j.note ? `${ok} ${j.note}` : ok }); load(); return true;
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (await call("POST", form, `اتعمل حساب ${form.full_name}.`)) setForm({ full_name: "", email: "", phone: "", role: "admin" });
  }

  const share = creds && `أهلاً 👋 ده حسابك على لوحة إدارة ${BRAND.ar}:\n${ADMIN_URL}/admin/login\nالإيميل: ${creds.email}\nالباسورد: ${creds.password}\nغيّر الباسورد بعد أول دخول.`;

  return (
    <>
      <div className="page-head">
        <div><h1>فريق الإدارة</h1><div className="muted small">الحسابات اللي بتدخل لوحة الإدارة. الصفحة دي وسجل النشاط بيظهروا ليك انت بس.</div></div>
      </div>
      {msg && <div className={"alert alert-" + msg.kind} style={{ marginBottom: 12 }}>{msg.text}</div>}
      {creds && (
        <div className="alert alert-success" style={{ marginBottom: 12 }}>
          <b>بيانات الدخول (بتظهر مرة واحدة بس):</b>
          <div className="ltr" style={{ margin: "6px 0" }}>{creds.email} · <b>{creds.password}</b></div>
          <div className="row">
            <button className="btn btn-sm" onClick={() => navigator.clipboard.writeText(share!)}>انسخ الرسالة</button>
            <a className="btn btn-sm" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(share!)}`}>ابعتها واتساب</a>
          </div>
        </div>
      )}

      <div className="card" style={{ overflowX: "auto", marginBottom: 16 }}>
        <table className="table">
          <thead><tr><th>الاسم</th><th>الإيميل</th><th>الصلاحية</th><th>آخر دخول</th><th>آخر نشاط</th><th></th></tr></thead>
          <tbody>
            {staff.map((m) => (
              <tr key={m.id} style={{ opacity: m.disabled ? 0.5 : 1 }}>
                <td><b>{m.full_name}</b>{m.is_owner && <span className="chip chip-brand" style={{ marginInlineStart: 6 }}>المدير</span>}{m.disabled && <span className="chip chip-danger" style={{ marginInlineStart: 6 }}>موقوف</span>}</td>
                <td className="ltr small">{m.email}</td>
                <td>{m.is_owner ? "كاملة + الرقابة" : "كاملة"}</td>
                <td className="small">{m.last_sign_in ? dateTime(m.last_sign_in) : "—"}</td>
                <td className="small">{m.last_activity ? dateTime(m.last_activity) : "—"}</td>
                <td>
                  {!m.is_owner && (
                    <div className="row" style={{ flexWrap: "nowrap" }}>
                      <a className="btn btn-sm btn-ghost" href={`/admin/activity?who=${m.id}`}>نشاطه</a>
                      <button className="btn btn-sm" disabled={busy} onClick={() => call("PATCH", { id: m.id, action: "reset" }, "اتعمل باسورد جديد.")}>باسورد جديد</button>
                      {m.disabled
                        ? <button className="btn btn-sm" disabled={busy} onClick={() => call("PATCH", { id: m.id, action: "enable" }, "الحساب رجع يشتغل.")}>رجّعه</button>
                        : <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => confirm(`توقف حساب ${m.full_name}؟ مش هيقدر يدخل تاني لحد ما ترجّعه.`) && call("PATCH", { id: m.id, action: "disable" }, "الحساب اتوقف.")}>وقّفه</button>}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form className="card card-pad stack" onSubmit={add} style={{ maxWidth: 640 }}>
        <h2>ضيف حد للإدارة</h2>
        <div className="grid-2">
          <div className="field"><label>الاسم</label><input className="input" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} placeholder="محمد سامح" /></div>
          <div className="field"><label>الإيميل (هيدخل بيه)</label><input className="input ltr" style={{ display: "block" }} type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
          <div className="field"><label>الموبايل</label><input className="input ltr" style={{ display: "block" }} inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
        </div>
        <button className="btn btn-primary" disabled={busy}>اعمل الحساب</button>
        <div className="small muted">هياخد صلاحيات كاملة على اللوحة، ماعدا الصفحة دي وسجل النشاط. هيظهرلك باسورد مرة واحدة تبعته له. كل اللي بيعمله على اللوحة بيتسجل في "سجل النشاط".</div>
      </form>
    </>
  );
}
