"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { SOURCE_LABEL, STATUS_CHIP, STATUS_LABEL, errorText, money } from "@/lib/format";
import { STAGES, ago, whenShort, whenText, type StageKey } from "@/lib/admin";
import NewRequestModal from "@/components/NewRequestModal";
import RequestDetail from "@/components/admin/RequestDetail";
import Icon from "@/components/admin/icons";
import { payChip } from "@/components/PaymentPanel";
import { SELECT, latestOffer, moneyPending, openOffers, refundOwed, stageOf, waitingOf, type Req } from "@/components/admin/request-data";

type View = "open" | "completed" | "cancelled";
type Quick = "all" | "late" | "money" | "urgent";
const VIEWS: { key: View; label: string }[] = [{ key: "open", label: "شغالة" }, { key: "completed", label: "خلصت" }, { key: "cancelled", label: "ملغية" }];

export default function RequestsBoard() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const params = useSearchParams();
  const openId = params.get("r");
  const [rows, setRows] = useState<Req[]>([]);
  const [linked, setLinked] = useState<Req | null>(null);       // opened from a link but older than the list
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [view, setView] = useState<View>("open");
  const [quick, setQuick] = useState<Quick>("all");
  const [stage, setStage] = useState<StageKey>((params.get("stage") as StageKey) || "price");   // phones show one stage at a time
  const [q, setQ] = useState("");
  const [showNew, setShowNew] = useState(params.get("new") === "1");
  const [, setTick] = useState(0);

  const load = useCallback(async () => {
    const since = new Date(Date.now() - 14 * 86400000).toISOString();
    const { data, error } = await supabase.from("requests").select(SELECT)
      .or(`status.not.in.(completed,cancelled),scheduled_at.gte.${since}`)
      .order("scheduled_at", { ascending: true }).limit(300);
    if (error) setError(errorText(error));
    else { setRows((data as unknown as Req[]) || []); setError(""); }
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    load();
    const ch = supabase.channel("admin-requests");
    for (const table of ["requests", "offers", "payments", "visits"]) ch.on("postgres_changes", { event: "*", schema: "public", table }, () => load());
    ch.subscribe();
    const poll = setInterval(load, 60000);                         // safety net if the live connection drops
    const clock = setInterval(() => setTick((t) => t + 1), 30000); // refresh "waiting since"
    return () => { supabase.removeChannel(ch); clearInterval(poll); clearInterval(clock); };
  }, [supabase, load]);

  const inList = rows.find((r) => r.id === openId) || null;
  const loadLinked = useCallback(async () => {
    if (!openId) return;
    const { data, error } = await supabase.from("requests").select(SELECT).eq("id", openId).maybeSingle();
    if (error) setError(errorText(error)); else if (!data) setError("مش لاقيين الطلب ده"); else setLinked(data as unknown as Req);
  }, [supabase, openId]);
  const missing = !loading && !!openId && !inList;
  useEffect(() => { if (missing) loadLinked(); }, [missing, loadLinked]);
  const selected = inList || (linked?.id === openId ? linked : null);

  const show = useCallback((id: string | null) => router.replace(id ? `/admin/requests?r=${id}` : "/admin/requests", { scroll: false }), [router]);
  useEffect(() => { const s = params.get("stage"); if (s) { setStage(s as StageKey); setView("open"); } }, [params]);

  const late = (r: Req) => waitingOf(r, stageOf(r)).late;
  const inView = useMemo(() => rows.filter((r) => (view === "open" ? !["completed", "cancelled"].includes(r.status) : r.status === view)), [rows, view]);
  // money can be waiting on a cancelled or finished request too, so this filter looks at everything
  const money_ = useMemo(() => rows.filter((r) => moneyPending(r) || refundOwed(r)), [rows]);
  const text = q.trim().toLowerCase();
  const match = (r: Req) => !text || [String(r.code), r.patients?.full_name, r.customers?.full_name, r.customers?.phone, r.patients?.district, latestOffer(r)?.nurses?.full_name, r.services?.name_ar]
    .some((x) => x?.toLowerCase().includes(text));
  const list = (quick === "money" ? money_ : inView).filter((r) => match(r) && (quick !== "late" || late(r)) && (quick !== "urgent" || r.urgent));
  const board = view === "open" && quick !== "money";
  const QUICK: { key: Quick; label: string; n: number }[] = [
    { key: "all", label: "الكل", n: inView.length },
    { key: "late", label: "متأخرة", n: inView.filter(late).length },
    { key: "money", label: "تحويلات واسترداد", n: money_.length },
    { key: "urgent", label: "عاجلة", n: inView.filter((r) => r.urgent).length },
  ];

  return (
    <>
      <div className="page-head">
        <h1>الطلبات</h1>
        <div className="row a-head-tools">
          <div className="a-filter"><Icon name="search" size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="فلتر بالاسم أو المنطقة أو الممرض" aria-label="فلتر الطلبات" /></div>
          <button className="btn btn-primary" onClick={() => setShowNew(true)}><Icon name="plus" size={16} />طلب جديد</button>
        </div>
      </div>
      {error && <div className="alert alert-danger" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="a-toolbar">
        <div className="a-seg" role="tablist" aria-label="الطلبات">
          {VIEWS.map((v) => <button key={v.key} role="tab" aria-selected={view === v.key} onClick={() => { setView(v.key); setQuick("all"); }}>{v.label}</button>)}
        </div>
        <div className="a-pills">
          {QUICK.filter((x) => x.key === "all" || x.n > 0 || x.key === quick).map((x) => (
            <button key={x.key} aria-pressed={quick === x.key} className={x.key === "late" ? "late" : ""} onClick={() => setQuick(x.key)}>{x.label} <b>{x.n}</b></button>
          ))}
        </div>
      </div>

      {loading && <div className="card empty">بيحمّل...</div>}
      {!loading && board && (
        <>
          <div className="a-stage-pick" role="tablist" aria-label="المرحلة">
            {STAGES.map((s) => (
              <button key={s.key} role="tab" aria-selected={stage === s.key} onClick={() => setStage(s.key)}>
                <b>{list.filter((r) => stageOf(r) === s.key).length}</b>{s.label}
              </button>
            ))}
          </div>
          <div className="a-board">
            {STAGES.map((s) => {
              const col = list.filter((r) => stageOf(r) === s.key);
              return (
                <section key={s.key} className={"a-col" + (stage === s.key ? " on" : "")} aria-label={s.label}>
                  <header><h2>{s.label}</h2><b>{col.length}</b><p>{s.hint}</p></header>
                  <div>
                    {col.map((r) => <Card key={r.id} r={r} stage={s.key} selected={r.id === openId} onClick={() => show(r.id)} />)}
                    {col.length === 0 && <div className="a-col-empty">مفيش طلبات هنا</div>}
                  </div>
                </section>
              );
            })}
          </div>
        </>
      )}
      {!loading && !board && (
        <div className="a-rows">
          {list.length === 0 && <div className="card empty">{text ? "مفيش طلب بالكلام ده" : "مفيش طلبات هنا"}</div>}
          {[...list].sort((a, b) => b.scheduled_at.localeCompare(a.scheduled_at)).map((r) => (
            <button key={r.id} className={"a-row req-item" + (r.id === openId ? " selected" : "")} onClick={() => show(r.id)}>
              <span><b>{r.patients?.full_name}</b><small>#{r.code} · {r.packages?.name_ar || r.services?.name_ar}</small></span>
              <span><small>{whenText(r.scheduled_at)}</small><small>{latestOffer(r)?.nurses?.full_name || SOURCE_LABEL[r.source] || r.source}</small></span>
              <span className="a-row-end">{payChip(r) ? <i className={"chip " + payChip(r)!.cls}>{payChip(r)!.text}</i> : <i className={"chip " + STATUS_CHIP[r.status]}>{STATUS_LABEL[r.status]}</i>}<b>{money(r.total)}</b></span>
            </button>
          ))}
        </div>
      )}

      {selected && <RequestDetail key={selected.id} r={selected} onClose={() => show(null)} onChanged={() => { load(); if (!inList) loadLinked(); }}
        onDeleted={() => { setRows((x) => x.filter((r) => r.id !== selected.id)); setLinked(null); show(null); load(); }} />}
      {showNew && <NewRequestModal onClose={() => { setShowNew(false); if (params.get("new")) show(null); }} onCreated={(id) => { setShowNew(false); setView("open"); show(id); load(); }} />}
    </>
  );
}

function Card({ r, stage, selected, onClick }: { r: Req; stage: StageKey; selected: boolean; onClick: () => void }) {
  const { since, late } = waitingOf(r, stage);
  const offer = latestOffer(r);
  const sent = openOffers(r).length;
  // after a swap the visit knows who is really going, the offer doesn't
  const visits = [...(r.visits || [])].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const visit = visits.find((v) => ["on_the_way", "arrived", "started"].includes(v.status)) || visits.find((v) => ["scheduled", "confirmed"].includes(v.status));
  const nurse = stage === "price" || stage === "nurse"
    ? (r.status === "nurse_accepted" ? `${offer?.nurses?.full_name} متاح` : sent ? `اتبعت لـ ${sent === 1 ? openOffers(r)[0].nurses?.full_name : `${sent} ممرضين`}` : "لسه مااتبعتش لحد")
    : (visit ? visit.nurses?.full_name : offer?.nurses?.full_name) || "من غير ممرض";
  return (
    <button className={"a-card req-item" + (late ? " late" : "") + (selected ? " selected" : "")} onClick={onClick}>
      <span className="a-card-top"><b>{r.patients?.full_name}</b><small>#{r.code}</small></span>
      <span className="muted">{r.packages?.name_ar || r.services?.name_ar}{Number(r.sessions) > 1 ? ` (${(r.visits || []).filter((v) => v.status === "completed").length}/${r.sessions})` : ""}</span>
      <span>{whenShort(stage === "active" || stage === "upcoming" ? visit?.starts_at || r.scheduled_at : r.scheduled_at)}</span>
      <span className="muted">{r.patients?.district || r.patients?.zones?.name_ar || "—"} · {nurse}</span>
      {(since || r.urgent || moneyPending(r) || (stage === "upcoming" && late)) && (
        <span className="a-card-foot">
          {since && <small className={late ? "late" : ""}>مستني {ago(since)}</small>}
          {stage === "upcoming" && late && <small className="late">لسه ماتحركش</small>}
          {r.urgent && <i className="chip chip-danger">عاجل</i>}
          {moneyPending(r) && <i className="chip chip-warning">تحويل</i>}
        </span>
      )}
    </button>
  );
}
