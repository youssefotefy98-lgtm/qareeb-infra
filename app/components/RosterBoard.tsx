"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "@/components/LangLink";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import SessionPanel, { type Session } from "@/components/SessionPanel";
import { useT } from "@/components/I18n";
import { localeOf, pageLang } from "@/lib/i18n";

type Row = Session & {
  requests: {
    id: string; code: number; status: string; sessions: number; package_id: number | null;
    services: { name_ar: string; kind: string } | null; packages: { name_ar: string } | null;
    patients: { full_name: string; district: string | null } | null; customers: { full_name: string; phone: string } | null;
  };
};

const SELECT = `id, status, starts_at, ends_at, session_no, nurse_id, open_since, nurse_amount, started_at, ended_at, due_at, nurse_out_at, confirm_asked_at, nurse_confirmed_at, end_reason, end_note, early_seen_at,
  nurses!visits_nurse_id_fkey(full_name, phone),
  shift_claims(id, status, created_at, nurses!shift_claims_nurse_id_fkey(full_name, phone)),
  requests!inner(id, code, status, sessions, package_id, services(name_ar, kind), packages(name_ar), patients(full_name, district), customers(full_name, phone))`;

const COLORS = ["#0E7C66", "#2F6FDE", "#B4531B", "#7A3FC2", "#B8255F", "#2A8A3E", "#8A6A00", "#0F6E8C", "#9C3D2E", "#5B5FC7"];
const cairoDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const monthLabel = (y: number, m: number) => new Date(Date.UTC(y, m, 15)).toLocaleDateString(localeOf(pageLang()), { month: "long", year: "numeric" });

/** Monthly roster: every ongoing case by day, who covers it, gaps and open shifts */
export default function RosterBoard() {
  const { t } = useT();
  const supabase = supabaseBrowser();
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [rows, setRows] = useState<Row[]>([]);
  const [onlyPackages, setOnlyPackages] = useState(true);
  const [open, setOpen] = useState<Row | null>(null);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);
  const days = new Date(Date.UTC(ym.y, ym.m + 1, 0)).getUTCDate();
  const pad = (n: number) => String(n).padStart(2, "0");

  const load = useCallback(async () => {
    const from = new Date(Date.UTC(ym.y, ym.m, 1, -2)).toISOString();          // Cairo midnight
    const to = new Date(Date.UTC(ym.y, ym.m + 1, 1, -2)).toISOString();
    const { data, error } = await supabase.from("visits").select(SELECT).gte("starts_at", from).lt("starts_at", to).neq("status", "cancelled").order("starts_at");
    if (error) setMsg({ kind: "danger", text: errorText(error) }); else setRows((data as unknown as Row[]) || []);
  }, [supabase, ym]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const ch = supabase.channel("roster")
      .on("postgres_changes", { event: "*", schema: "public", table: "visits" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "shift_claims" }, () => load()).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [supabase, load]);

  const shown = rows.filter((r) => !onlyPackages || Number(r.requests.sessions) > 1 || r.requests.services?.kind !== "quick");
  const cases = useMemo(() => {
    const m = new Map<string, { req: Row["requests"]; byDay: Record<string, Row[]> }>();
    for (const r of shown) {
      const k = r.requests.id;
      if (!m.has(k)) m.set(k, { req: r.requests, byDay: {} });
      const d = cairoDay(r.starts_at);
      (m.get(k)!.byDay[d] ||= []).push(r);
    }
    return [...m.values()];
  }, [shown]);
  const nurseColor = useMemo(() => {
    const ids = [...new Set(rows.map((r) => r.nurse_id).filter(Boolean))] as string[];
    return Object.fromEntries(ids.map((id, i) => [id, COLORS[i % COLORS.length]]));
  }, [rows]);
  const load_ = useMemo(() => {
    const c: Record<string, { name: string; n: number }> = {};
    for (const r of rows) if (r.nurse_id) { c[r.nurse_id] ||= { name: r.nurses?.full_name || "—", n: 0 }; c[r.nurse_id].n++; }
    return Object.entries(c).sort((a, b) => b[1].n - a[1].n);
  }, [rows]);
  const openCount = rows.filter((r) => !r.nurse_id && ["scheduled", "confirmed"].includes(r.status)).length;
  const claimCount = rows.reduce((s, r) => s + (r.shift_claims || []).filter((c) => c.status === "pending").length, 0);
  const today = cairoDay(new Date().toISOString());
  // open on today's column
  useEffect(() => {
    const el = document.querySelector(".rs thead .rs-today");
    if (el) el.scrollIntoView({ block: "nearest", inline: "center" });
  }, [cases.length, ym]);

  async function renew(reqId: string, code: number) {
    if (!confirm(t("تعمل باقة جديدة لنفس الحالة (طلب #{code}) تبدأ بعد آخر جلسة، وتتبعت لنفس الممرض؟", { code }))) return;
    const { data, error } = await supabase.rpc("renew_package", { p_request: reqId });
    setMsg(error ? { kind: "danger", text: errorText(error) } : { kind: "success", text: t("اتعمل طلب التجديد واتبعت لنفس الممرض. لما يقول متاح والعميل يدفع، أكّد من صفحة الطلبات.") });
    if (!error && data) load();
  }

  return (
    <>
      <div className="page-head">
        <div><h1>{t("الروستر")}</h1><div className="muted small">{t("كل حالة وكل يوم في الشهر: مين رايح، وفين الفراغات. دوس على أي خانة تغيّر الممرض أو تعرضها على الممرضين.")}</div></div>
        <div className="row" style={{ flexWrap: "nowrap" }}>
          <button className="btn btn-sm" onClick={() => setYm(({ y, m }) => (m === 0 ? { y: y - 1, m: 11 } : { y, m: m - 1 }))}>{t("‹ اللي فات")}</button>
          <b style={{ minWidth: 120, textAlign: "center" }}>{monthLabel(ym.y, ym.m)}</b>
          <button className="btn btn-sm" onClick={() => setYm(({ y, m }) => (m === 11 ? { y: y + 1, m: 0 } : { y, m: m + 1 }))}>{t("الجاي ›")}</button>
        </div>
      </div>
      {msg && <div className={"alert alert-" + msg.kind} style={{ marginBottom: 10 }}>{msg.text}</div>}
      <div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
        {openCount > 0 && <span className="chip chip-danger">{t("⚠️ {openCount} جلسة من غير ممرض", { openCount })}</span>}
        {claimCount > 0 && <span className="chip chip-warning">{t("🙋 {claimCount} ممرض عايز ياخد شيفت", { claimCount })}</span>}
        <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={onlyPackages} onChange={(e) => setOnlyPackages(e.target.checked)} />{" "}{t("الحالات المستمرة بس (باقات وشيفتات)")}</label>
      </div>
      {load_.length > 0 && (
        <div className="row" style={{ gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
          {load_.map(([id, x]) => <span key={id} className="small"><span className="rs-dot" style={{ background: nurseColor[id] }} />{" "}{t("{name} · {n} جلسة", { name: x.name, n: x.n })}</span>)}
        </div>
      )}
      <div className="card rs-wrap">
        {cases.length === 0 ? <div className="card-pad muted">{t("مفيش حالات في الشهر ده.")}</div> : (
          <table className="rs">
            <thead>
              <tr>
                <th className="rs-case">{t("الحالة")}</th>
                {Array.from({ length: days }, (_, i) => {
                  const d = `${ym.y}-${pad(ym.m + 1)}-${pad(i + 1)}`;
                  const wd = new Date(Date.UTC(ym.y, ym.m, i + 1)).toLocaleDateString(localeOf(pageLang()), { weekday: "narrow", timeZone: "UTC" });
                  return <th key={d} className={d === today ? "rs-today" : ""}><div>{i + 1}</div><div className="rs-wd">{wd}</div></th>;
                })}
              </tr>
            </thead>
            <tbody>
              {cases.map(({ req, byDay }) => (
                <tr key={req.id}>
                  <th className="rs-case">
                    <Link href={`/admin/requests`} className="rs-name">{req.patients?.full_name}</Link>
                    <div className="small muted">#{req.code} · {t(req.packages?.name_ar) || t(req.services?.name_ar)}</div>
                    <div className="small muted">{req.customers?.full_name} · {t(req.patients?.district) || ""}</div>
                    {req.package_id && req.status !== "cancelled" && <button className="btn btn-sm btn-ghost" style={{ padding: "2px 8px", minHeight: 26 }} onClick={() => renew(req.id, req.code)}>{t("↻ جدّد")}</button>}
                  </th>
                  {Array.from({ length: days }, (_, i) => {
                    const d = `${ym.y}-${pad(ym.m + 1)}-${pad(i + 1)}`;
                    const list = byDay[d] || [];
                    return (
                      <td key={d} className={d === today ? "rs-today" : ""}>
                        {list.map((v) => {
                          const claims = (v.shift_claims || []).filter((c) => c.status === "pending").length;
                          const gap = !v.nurse_id && ["scheduled", "confirmed"].includes(v.status);
                          return (
                            <button key={v.id} type="button" onClick={() => setOpen(v)}
                              title={`${v.nurses?.full_name || (v.open_since ? t("معروضة على الممرضين") : t("مفيش ممرض"))} · ${new Date(v.starts_at).toLocaleTimeString(localeOf(pageLang()), { timeZone: "Africa/Cairo", hour: "numeric", minute: "2-digit" })}`}
                              className={"rs-cell" + (gap ? (v.open_since ? " open" : " gap") : "") + (v.status === "completed" ? " done" : "")}
                              style={v.nurse_id ? { background: nurseColor[v.nurse_id] } : undefined}>
                              {v.nurse_id ? (v.nurses?.full_name || "?").slice(0, 2) : v.open_since ? t("؟") : "!"}
                              {v.status === "completed" && <span className="rs-tick">✓</span>}
                              {claims > 0 && <span className="rs-badge">{claims}</span>}
                            </button>
                          );
                        })}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="small muted" style={{ marginTop: 8 }}>{t("الألوان = الممرضين ·")}{" "}<b>{t("؟")}</b>{" "}{t("معروضة على الممرضين ·")}{" "}<b>!</b>{" "}{t("من غير ممرض · ✓ خلصت")}</div>
      {open && <SessionPanel s={open} title={`${open.requests.patients?.full_name} · #${open.requests.code}`} sessions={Number(open.requests.sessions)}
        onClose={() => setOpen(null)} onDone={() => { load(); }} />}
    </>
  );
}
