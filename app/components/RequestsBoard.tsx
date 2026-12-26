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
import { useT } from "@/components/I18n";

type View = "open" | "completed" | "cancelled";
type Quick = "all" | "late" | "money" | "urgent";
const VIEWS: { key: View; label: string }[] = [{ key: "open", label: "شغالة" }, { key: "completed", label: "خلصت" }, { key: "cancelled", label: "ملغية" }];

export default function RequestsBoard() {
  const { t: say, all } = useT();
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
    if (error) setError(errorText(error)); else if (!data) setError(say("مش لاقيين الطلب ده")); else setLinked(data as unknown as Req);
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
    { key: "all", label: say("الكل"), n: inView.length },
    { key: "late", label: say("متأخرة"), n: inView.filter(late).length },
    { key: "money", label: say("تحويلات واسترداد"), n: money_.length },
    { key: "urgent", label: say("عاجلة"), n: inView.filter((r) => r.urgent).length },
  ];

  return (
    <>
      <div className="page-head">
        <h1>{say("الطلبات")}</h1>
        <div className="row a-head-tools">
          <div className="a-filter"><Icon name="search" size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={say("فلتر بالاسم أو المنطقة أو الممرض")} aria-label={say("فلتر الطلبات")} /></div>
          <button className="btn btn-primary" onClick={() => setShowNew(true)}><Icon name="plus" size={16} />{say("طلب جديد")}</button>
        </div>
      </div>
      {error && <div className="alert alert-danger" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="a-toolbar">
        <div className="a-seg" role="tablist" aria-label={say("الطلبات")}>
          {all(VIEWS).map((v) => <button key={v.key} role="tab" aria-selected={view === v.key} onClick={() => { setView(v.key); setQuick("all"); }}>{v.label}</button>)}
        </div>
        <div className="a-pills">
          {QUICK.filter((x) => x.key === "all" || x.n > 0 || x.key === quick).map((x) => (
            <button key={x.key} aria-pressed={quick === x.key} className={x.key === "late" ? "late" : ""} onClick={() => setQuick(x.key)}>{x.label} <b>{x.n}</b></button>
          ))}
        </div>
      </div>

      {loading && <div className="card empty">{say("بيحمّل...")}</div>}
      {!loading && board && (
        <>
          <div className="a-stage-pick" role="tablist" aria-label={say("المرحلة")}>
            {all(STAGES).map((s) => (
              <button key={s.key} role="tab" aria-selected={stage === s.key} onClick={() => setStage(s.key)}>
                <b>{list.filter((r) => stageOf(r) === s.key).length}</b>{s.label}
              </button>
            ))}
          </div>
          <div className="a-board">
            {all(STAGES).map((s) => {
              const col = list.filter((r) => stageOf(r) === s.key);
              return (
                <section key={s.key} className={"a-col" + (stage === s.key ? " on" : "")} aria-label={s.label}>
                  <header><h2>{s.label}</h2><b>{col.length}</b><p>{s.hint}</p></header>
                  <div>
                    {col.map((r) => <Card key={r.id} r={r} stage={s.key} selected={r.id === openId} onClick={() => show(r.id)} />)}
                    {col.length === 0 && <div className="a-col-empty">{say("مفيش طلبات هنا")}</div>}
                  </div>
                </section>
              );
            })}
          </div>
        </>
      )}
      {!loading && !board && (
        <div className="a-rows">
          {list.length === 0 && <div className="card empty">{text ? say("مفيش طلب بالكلام ده") : say("مفيش طلبات هنا")}</div>}
          {[...list].sort((a, b) => b.scheduled_at.localeCompare(a.scheduled_at)).map((r) => (
            <button key={r.id} className={"a-row req-item" + (r.id === openId ? " selected" : "")} onClick={() => show(r.id)}>
              <span><b>{r.patients?.full_name}</b><small>#{r.code} · {say(r.packages?.name_ar) || say(r.services?.name_ar)}</small></span>
              <span><small>{whenText(r.scheduled_at)}</small><small>{latestOffer(r)?.nurses?.full_name || all(SOURCE_LABEL)[r.source] || r.source}</small></span>
              <span className="a-row-end">{payChip(r) ? <i className={"chip " + payChip(r)!.cls}>{payChip(r)!.text}</i> : <i className={"chip " + STATUS_CHIP[r.status]}>{all(STATUS_LABEL)[r.status]}</i>}<b>{money(r.total)}</b></span>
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
  const { t: say } = useT();
  const { since, late } = waitingOf(r, stage);
  const offer = latestOffer(r);
  const sent = openOffers(r).length;
  // after a swap the visit knows who is really going, the offer doesn't
  const visits = [...(r.visits || [])].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const visit = visits.find((v) => ["on_the_way", "arrived", "started"].includes(v.status)) || visits.find((v) => ["scheduled", "confirmed"].includes(v.status));
  const nurse = stage === "price" || stage === "nurse"
    ? (r.status === "nurse_accepted" ? say("{full_name} متاح", { full_name: offer?.nurses?.full_name }) : sent ? say("اتبعت لـ {x}", { x: sent === 1 ? openOffers(r)[0].nurses?.full_name : say("{sent} ممرضين", { sent }) }) : say("لسه مااتبعتش لحد"))
    : (visit ? visit.nurses?.full_name : offer?.nurses?.full_name) || say("من غير ممرض");
  return (
    <button className={"a-card req-item" + (late ? " late" : "") + (selected ? " selected" : "")} onClick={onClick}>
      <span className="a-card-top"><b>{r.patients?.full_name}</b><small>#{r.code}</small></span>
      <span className="muted">{say(r.packages?.name_ar) || say(r.services?.name_ar)}{Number(r.sessions) > 1 ? ` (${(r.visits || []).filter((v) => v.status === "completed").length}/${r.sessions})` : ""}</span>
      <span>{whenShort(stage === "active" || stage === "upcoming" ? visit?.starts_at || r.scheduled_at : r.scheduled_at)}</span>
      <span className="muted">{say(r.patients?.district) || say(r.patients?.zones?.name_ar) || "—"} · {nurse}</span>
      {(since || r.urgent || moneyPending(r) || (stage === "upcoming" && late)) && (
        <span className="a-card-foot">
          {since && <small className={late ? "late" : ""}>{say("مستني {since}", { since: ago(since) })}</small>}
          {stage === "upcoming" && late && <small className="late">{say("لسه ماتحركش")}</small>}
          {r.urgent && <i className="chip chip-danger">{say("عاجل")}</i>}
          {moneyPending(r) && <i className="chip chip-warning">{say("تحويل")}</i>}
        </span>
      )}
    </button>
  );
}
