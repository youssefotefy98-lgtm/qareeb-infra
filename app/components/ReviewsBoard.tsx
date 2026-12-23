"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { dateTime, errorText } from "@/lib/format";

type Rating = {
  id: string; stars: number; comment: string | null; created_at: string; published: boolean; public_name: string | null;
  visits: { nurses: { full_name: string } | null; requests: { code: number; customers: { full_name: string } | null; services: { name_ar: string } | null;
    patients: { district: string | null } | null } | null } | null;
};

/**
 * Customer ratings. Nothing reaches the website until management publishes it; the site shows the first name
 * and area only. The home page shows the reviews section once three are published.
 */
export default function ReviewsBoard() {
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Rating[]>([]);
  const [tab, setTab] = useState<"new" | "published" | "all">("new");
  const [names, setNames] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("ratings")
      .select("id, stars, comment, created_at, published, public_name, visits(nurses!visits_nurse_id_fkey(full_name), requests(code, customers(full_name), services(name_ar), patients(district)))")
      .order("created_at", { ascending: false }).limit(300);
    if (error) setMsg({ kind: "danger", text: errorText(error) });
    setRows((data as Rating[] | null) || []);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  async function publish(r: Rating, on: boolean) {
    setMsg(null);
    const { error } = await supabase.rpc("publish_review", { p_rating: r.id, p_publish: on, p_name: names[r.id] ?? null });
    if (error) setMsg({ kind: "danger", text: errorText(error) });
    else { setMsg({ kind: "success", text: on ? "اتنشر على الموقع." : "اتشال من الموقع." }); load(); }
  }

  const shown = rows.filter((r) => tab === "all" ? true : tab === "published" ? r.published : !r.published && !!r.comment?.trim());
  const published = rows.filter((r) => r.published).length;
  const avg = rows.length ? (rows.reduce((s, r) => s + r.stars, 0) / rows.length).toFixed(1) : "-";

  return (
    <div className="stack">
      <div className="page-head">
        <div><h1>تقييمات العملاء</h1>
          <div className="muted small">متوسط {avg} ★ من {rows.length} تقييم · منشور على الموقع {published}{published < 3 ? " (قسم التقييمات بيظهر على الموقع من 3)" : ""}</div></div>
      </div>
      <div className="tabs" role="tablist">
        {([["new", "مستنية قرارك"], ["published", "منشورة"], ["all", "الكل"]] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={"tab" + (tab === k ? " active" : "")} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {msg && <div className={"alert alert-" + msg.kind}>{msg.text}</div>}
      {shown.length === 0 && <div className="card card-pad muted">{tab === "new" ? "مفيش تقييمات جديدة بتعليق." : "مفيش حاجة هنا."}</div>}
      {shown.map((r) => {
        const q = r.visits?.requests;
        const first = (q?.customers?.full_name || "").split(" ")[0];
        return (
          <div key={r.id} className="card card-pad stack" style={{ gap: 8 }}>
            <div className="row-between" style={{ flexWrap: "wrap", gap: 8 }}>
              <div><span style={{ color: "#f5a524", letterSpacing: 2 }}>{"★".repeat(r.stars)}</span><span style={{ color: "var(--border)" }}>{"★".repeat(5 - r.stars)}</span>
                <span className="small muted"> · طلب #{q?.code} · {q?.services?.name_ar} · {r.visits?.nurses?.full_name || "-"} · {dateTime(r.created_at)}</span></div>
              {r.published && <span className="chip chip-success">منشور</span>}
            </div>
            {r.comment ? <p style={{ margin: 0, lineHeight: 1.8 }}>{r.comment}</p> : <p className="small muted" style={{ margin: 0 }}>من غير تعليق</p>}
            <div className="small muted">العميل: {q?.customers?.full_name || "-"}{q?.patients?.district ? ` · ${q.patients.district}` : ""}</div>
            {r.comment && (
              <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
                <div className="field" style={{ margin: 0 }}><label className="small">الاسم اللي هيظهر</label>
                  <input className="input" style={{ minHeight: 34, width: 180 }} value={names[r.id] ?? r.public_name ?? first}
                    onChange={(e) => setNames((n) => ({ ...n, [r.id]: e.target.value }))} /></div>
                {r.published
                  ? <button className="btn btn-sm" onClick={() => publish(r, false)}>شيله من الموقع</button>
                  : <button className="btn btn-sm btn-primary" onClick={() => publish(r, true)}>انشره على الموقع</button>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
