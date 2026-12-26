"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "@/components/LangLink";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import PostsTab from "@/components/marketing/PostsTab";
import SourcesTab from "@/components/marketing/SourcesTab";
import type { Act, Notify } from "@/components/marketing/shared";
import { useT } from "@/components/I18n";

type Step = { id: number; title: string; action: string; evidence: string | null; source_url: string | null; status: string; created_at: string };
const TABS = [["posts", "المحتوى"], ["sources", "العملاء منين"], ["steps", "خطوات من المنافسين"]] as const;

/** Content to publish by hand, where customers come from and what each one cost, and steps from the competitor radar */
export default function MarketingBoard() {
  const { t: say, all } = useT();
  const router = useRouter();
  const tab = useSearchParams().get("tab") || "posts";
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);
  const notify: Notify = useCallback((text, bad) => setMsg({ kind: bad ? "danger" : "success", text }), []);
  const act: Act = useCallback(async (work, done) => {
    const { error } = await work;
    if (error) { notify(errorText(error), true); return false; }
    notify(done); return true;
  }, [notify]);
  useEffect(() => { if (msg?.kind === "success") { const t = setTimeout(() => setMsg(null), 5000); return () => clearTimeout(t); } }, [msg]);

  return (
    <>
      <div className="page-head">
        <div><h1>{say("التسويق")}</h1><div className="muted small">{say("مفيش حاجة هنا بتتنشر لوحدها، ولا بتشغّل إعلان. إنت بتنسخ الكلام وتنزّله بإيدك.")}</div></div>
        <div className="a-seg" role="tablist" aria-label={say("أقسام التسويق")}>
          {all(TABS).map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => { setMsg(null); router.replace(`/admin/marketing?tab=${k}`, { scroll: false }); }}>{label}</button>)}
        </div>
      </div>
      {msg && <div className={`alert alert-${msg.kind}`} role="status" style={{ marginBottom: 12 }}>{msg.text}</div>}
      {tab === "sources" ? <SourcesTab act={act} notify={notify} /> : tab === "steps" ? <StepsTab act={act} notify={notify} /> : <PostsTab act={act} notify={notify} />}
    </>
  );
}

function StepsTab({ act, notify }: { act: Act; notify: Notify }) {
  const { t: say } = useT();
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Step[] | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("marketing_actions").select("*").order("created_at", { ascending: false }).limit(100);
    if (error) notify(errorText(error), true);
    setRows((data as Step[]) || []);
  }, [supabase, notify]);
  useEffect(() => { load(); }, [load]);
  const close = async (r: Step, status: string, done: string) => {
    if (await act(supabase.from("marketing_actions").update({ status, closed_at: status === "open" ? null : new Date().toISOString() }).eq("id", r.id), done)) load();
  };
  if (!rows) return <div className="card empty">{say("بيحمّل...")}</div>;
  const open = rows.filter((r) => r.status === "open"), closed = rows.filter((r) => r.status !== "open");
  return (
    <div className="stack" style={{ gap: 16 }}>
      <section className="a-panel">
        <div className="a-panel-head"><h2>{say("خطوات مقترحة")}</h2><span className="muted small">{say("بتتجدد كل سبت من متابعة المنافسين")}</span></div>
        {open.length === 0 && <div className="muted a-pad">{say("مفيش خطوات مفتوحة. لو المنافسين عملوا حاجة تستاهل، هتلاقيها هنا يوم السبت.")}</div>}
        {open.map((r) => (
          <article key={r.id} className="mk-step">
            <div><b>{r.title}</b><p>{r.action}</p>
              {r.evidence && <small>{say("اللي حصل: {evidence}", { evidence: r.evidence })}{" "}{r.source_url && <a href={r.source_url} target="_blank" rel="noreferrer">{say("شوفه بنفسك")}</a>}</small>}</div>
            <div className="row"><button className="btn btn-sm btn-primary" onClick={() => close(r, "done", say("اتسجلت إنها اتعملت."))}>{say("اتعملت")}</button>
              <button className="btn btn-sm" onClick={() => close(r, "dismissed", say("اتشالت من القايمة."))}>{say("مش مناسبة")}</button></div>
          </article>
        ))}
      </section>
      {closed.length > 0 && <details className="a-details"><summary>{say("خطوات اتقفلت ({length})", { length: closed.length })}</summary><div className="a-panel">
        {closed.map((r) => <article key={r.id} className="mk-step"><div><b>{r.title}</b><small>{r.status === "done" ? say("اتعملت") : say("مش مناسبة")}</small></div>
          <button className="btn btn-sm" onClick={() => close(r, "open", say("رجعت للقايمة."))}>{say("رجّعها")}</button></article>)}</div></details>}
      <p className="muted small">{say("الخطوة اقتراح من البرنامج، والدليل اللي تحتها منقول زي ما اتسجل من صفحة المنافس.")}{" "}<Link href="/admin/marketing?tab=posts">{say("أفكار البوستات في المحتوى")}</Link></p>
    </div>
  );
}
