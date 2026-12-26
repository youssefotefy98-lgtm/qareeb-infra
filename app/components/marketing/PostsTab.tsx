"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import Icon from "@/components/admin/icons";
import { SITE_URL } from "@/lib/site";
import { copy, goLink, type Act, type Notify } from "@/components/marketing/shared";
import { useT } from "@/components/I18n";
import { tr, localeOf, pageLang } from "@/lib/i18n";

type Kind = "post" | "reel" | "ad" | "reply" | "partner";
type Post = {
  id: number; source_key: string | null; kind: Kind; audience: "family" | "nurse" | "partner"; title: string; body: string; visual: string | null; why: string | null;
  week_no: number | null; day_no: number | null; planned_on: string | null; status: "idea" | "ready" | "published" | "skipped";
  medical: boolean; checked_at: string | null; link_code: string | null; published_at: string | null; created_at: string;
};
const KIND: Record<Kind, string> = { post: "بوست", reel: "ريل", ad: "إعلان", reply: "رد أو رسالة", partner: "رسالة لشريك" };
const FILTERS: [string, string][] = [["all", "الكل"], ["post", "بوستات"], ["reel", "ريلز"], ["ad", "إعلانات"], ["reply", "ردود ورسايل"], ["partner", "شركاء"]];
const DAY = ["السبت", "الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة"];
const THEME = ["", "الثقة", "بعد المستشفى", "كبار السن", "أهلك في مصر"];
const STATUS = { idea: "مسودة", ready: "جاهز", published: "اتنشر", skipped: "مش هننزله" };
const CHIP = { idea: "", ready: "chip-brand", published: "chip-success", skipped: "" };
const dateText = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString(localeOf(pageLang()), { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const BLANK = { id: 0, source_key: null, kind: "post", audience: "family", title: "", body: "", visual: "", why: null, week_no: null, day_no: null, planned_on: null, status: "idea", medical: false, checked_at: null, link_code: null, published_at: null, created_at: "" } as Post;

/** Recruitment posts use the hiring page's own sources, so each place shows up in the hiring board */
const JOIN = [["facebook", "صفحة فيسبوك"], ["fb-group", "جروب تمريض"], ["whatsapp", "واتساب"], ["hospital", "مستشفى"], ["institute", "معهد أو كلية"], ["jobs", "موقع وظايف"], ["tiktok", "تيك توك"]];

/** The group a post is listed under, in reading order */
function group(p: Post): [number, string] {
  if (p.status === "published") return [90, tr("اتنشر")];
  if (p.status === "skipped") return [91, tr("مش هننزله")];
  if (p.week_no) return [p.week_no, tr("الأسبوع {week_no}{x}", { week_no: p.week_no, x: p.source_key?.startsWith("first-") && THEME[p.week_no] ? `: ${tr(THEME[p.week_no])}` : "" })];
  if (p.audience === "nurse") return [65, tr("بوستات توظيف")];
  if (p.kind === "ad") return [60, tr("الإعلانات (واقفة لحد ما تبدأها)")];
  if (p.kind === "reply" || p.kind === "partner") return [70, tr("رسايل وردود جاهزة للاستخدام")];
  return [0, tr("أفكار جديدة")];
}

export default function PostsTab({ act, notify }: { act: Act; notify: Notify }) {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Post[] | null>(null);
  const [kind, setKind] = useState("all");
  const [open, setOpen] = useState<Post | null>(null);
  const [start, setStart] = useState("");
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("marketing_posts").select("*").order("day_no").order("created_at", { ascending: false }).order("id").limit(500);
    if (error) notify(errorText(error), true);
    setRows((data as Post[]) || []);
  }, [supabase, notify]);
  useEffect(() => { load(); }, [load]);
  if (!rows) return <div className="card empty">{t("بيحمّل...")}</div>;

  const groups = new Map<number, { title: string; list: Post[] }>();
  for (const p of rows.filter((r) => kind === "all" || r.kind === kind)) {
    const [n, title] = group(p);
    if (!groups.has(n)) groups.set(n, { title, list: [] });
    groups.get(n)!.list.push(p);
  }
  const waiting = rows.filter((r) => r.medical && !r.checked_at && r.status === "idea").length;
  const dated = rows.some((r) => r.planned_on && r.status !== "published");
  const plan = async (d: string | null) => {
    if (await act(supabase.rpc("marketing_start", { p_start: d }), d ? t("المواعيد اتحطت. ده ترتيب ليك بس، ومفيش حاجة هتتنشر لوحدها.") : t("المواعيد اتشالت."))) load();
  };

  return (
    <>
      <div className="a-toolbar">
        <div className="a-pills" role="group" aria-label={t("النوع##type")}>{all(FILTERS).map(([k, l]) => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{l} {rows.filter((r) => k === "all" || r.kind === k).length}</button>)}</div>
        <button className="btn btn-sm btn-primary" style={{ marginInlineStart: "auto" }} onClick={() => setOpen(BLANK)}><Icon name="plus" size={16} />{t("بوست جديد")}</button>
      </div>
      {waiting > 0 && <div className="alert alert-warning small" style={{ marginBottom: 12 }}>{t("{waiting} من المسودات فيها معلومة طبية، ومش هتبقى جاهزة غير لما ممرض أو دكتور يراجعها.", { waiting })}</div>}
      <form className="mk-plan" onSubmit={(e) => { e.preventDefault(); plan(start); }}>
        <label htmlFor="mk-start">{t("لما تقرر تبدأ، اختار أول سبت وكل بوست ياخد ميعاده:")}</label>
        <input id="mk-start" className="input" type="date" required value={start} onChange={(e) => setStart(e.target.value)} />
        <button className="btn btn-sm">{t("حط المواعيد")}</button>
        {dated && <button type="button" className="btn btn-sm btn-ghost" onClick={() => plan(null)}>{t("شيل المواعيد")}</button>}
      </form>
      <div className="stack" style={{ gap: 14 }}>
        {groups.size === 0 && <div className="card empty">{t("مفيش حاجة من النوع ده.")}</div>}
        {[...groups].sort(([a], [b]) => a - b).map(([n, g]) => (
          <section key={n} className="a-panel">
            <div className="a-panel-head"><h2>{g.title}</h2></div>
            {g.list.map((p) => (
              <button key={p.id} className="mk-row" onClick={() => setOpen(p)}>
                <span className="mk-when">{p.planned_on ? dateText(p.planned_on) : p.day_no !== null ? all(DAY)[p.day_no] : ""}</span>
                <span className="mk-title"><b>{p.title}</b><small>{all(KIND)[p.kind]}{p.medical && !p.checked_at && p.status === "idea" ? t(" · محتاج مراجعة طبية") : ""}</small></span>
                <span className={`chip ${CHIP[p.status]}`}>{all(STATUS)[p.status]}</span>
              </button>
            ))}
          </section>
        ))}
      </div>
      {open && <PostDrawer key={open.id} post={open} act={act} notify={notify} onClose={() => setOpen(null)} onSaved={load} />}
    </>
  );
}

function PostDrawer({ post, act, notify, onClose, onSaved }: { post: Post; act: Act; notify: Notify; onClose: () => void; onSaved: () => Promise<void> }) {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [p, setP] = useState(post);
  const [f, setF] = useState({ kind: post.kind, title: post.title, body: post.body, visual: post.visual || "", medical: post.medical });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const isNew = !p.id;
  const dirty = f.kind !== p.kind || f.title !== p.title || f.body !== p.body || f.visual !== (p.visual || "") || f.medical !== p.medical;
  const close = () => { if (!dirty || window.confirm(t("فيه تعديل ماتحفظش. تقفل من غير حفظ؟"))) onClose(); };
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  });

  async function save(change: Partial<Post>, done: string) {
    setBusy(true); setErr("");
    const q = isNew ? supabase.from("marketing_posts").insert({ ...change, channel: change.kind === "ad" ? "fb_ads" : "facebook" }) : supabase.from("marketing_posts").update(change).eq("id", p.id);
    const { data, error } = await q.select("*").single();
    setBusy(false);
    if (error) { setErr(errorText(error)); return; }
    const row = data as Post;
    setP(row); setF({ kind: row.kind, title: row.title, body: row.body, visual: row.visual || "", medical: row.medical });
    notify(done); onSaved();
  }
  const saveText = () => save({ ...f, title: f.title.trim(), body: f.body.trim(), visual: f.visual.trim() || null, ...(isNew ? {} : { status: p.status === "ready" ? "idea" as const : p.status }) }, t("اتحفظ."));
  const needsCheck = p.medical && !p.checked_at;
  const locked = p.status === "published";

  return (
    <div className="a-drawer-back" onClick={close}>
      <aside className="a-drawer" role="dialog" aria-modal="true" aria-label={p.title || t("بوست جديد")} onClick={(e) => e.stopPropagation()}>
        <div className="a-drawer-head">
          <div><h2>{isNew ? t("بوست جديد") : p.title}</h2>{!isNew && <div className="small muted">{all(KIND)[p.kind]} · {all(STATUS)[p.status]}{p.planned_on ? ` · ${dateText(p.planned_on)}` : ""}</div>}</div>
          <button className="a-icon-btn" onClick={close} aria-label={t("إغلاق")}><Icon name="close" /></button>
        </div>
        <div className="a-drawer-body">
          {err && <div className="alert alert-danger small" role="alert">{err}</div>}
          {p.why && <div className="alert alert-info small"><b>{t("ليه البوست ده:")}{" "}</b>{p.why}</div>}
          {!isNew && !dirty && (
            <div className="a-next">
              {p.status === "idea" && needsCheck && <><h3>{t("محتاج مراجعة طبية")}</h3><p>{t("اقرا الكلام كله. لو فيه حاجة مش دقيقة، صلّحها واحفظ الأول.")}</p>
                <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => save({ checked_at: new Date().toISOString() }, t("اتسجلت المراجعة باسمك."))}>{t("أنا ممرض أو دكتور، وراجعت المعلومة")}</button></>}
              {p.status === "idea" && !needsCheck && <><h3>{t("الكلام عاجبك؟")}</h3><p>{t("علّمه جاهز، وانزّله وقت ما تقرر تبدأ.")}</p>
                <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => save({ status: "ready" }, t("بقى جاهز."))}>{t("جاهز للنشر")}</button></>}
              {p.status === "ready" && <><h3>{p.kind === "ad" ? t("جاهز، ومش شغال") : t("جاهز للنشر")}</h3><p>{t("انسخ الكلام ونزّله بإيدك، وبعدها علّمه هنا.")}</p>
                <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => save({ status: "published" }, t("اتسجل إنه اتنشر."))}>{t("أنا نزّلته")}</button></>}
              {locked && <><h3>{t("اتنشر")}</h3><p>{t("يوم {x}", { x: dateText((p.published_at || "").slice(0, 10)) })}</p></>}
              {p.status === "skipped" && <h3>{t("مش هننزله")}</h3>}
              <div className="row">
                <button className="btn btn-sm" onClick={() => copy(p.body, notify, t("الكلام اتنسخ."))}>{t("انسخ الكلام")}</button>
                {p.link_code && <button className="btn btn-sm" onClick={() => copy(goLink(p.link_code!), notify, t("اللينك اتنسخ. حطه في أول كومنت عشان نعرف مين جه منه."))}>{t("انسخ اللينك")}</button>}
                {p.audience === "nurse" && <select className="select mk-join" aria-label={t("انسخ لينك التقديم")} value="" onChange={(e) => copy(`${SITE_URL}/join?src=${e.target.value}`, notify, t("لينك التقديم اتنسخ."))}>
                  <option value="">{t("انسخ لينك التقديم لـ...")}</option>{all(JOIN).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
              </div>
            </div>
          )}
          {isNew && <div className="field"><label htmlFor="mk-kind">{t("النوع##type")}</label><select id="mk-kind" className="select" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as Kind })}>{Object.entries(all(KIND)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>}
          <div className="field"><label htmlFor="mk-title">{t("العنوان (ليك إنت)")}</label><input id="mk-title" className="input" disabled={locked} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
          <div className="field"><label htmlFor="mk-body">{t("الكلام")}</label><textarea id="mk-body" className="textarea mk-body" disabled={locked} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></div>
          <div className="field"><label htmlFor="mk-visual">{t("الصورة أو التصوير")}</label><textarea id="mk-visual" className="textarea" disabled={locked} value={f.visual} onChange={(e) => setF({ ...f, visual: e.target.value })} /></div>
          {!locked && <label className="check" style={{ gap: 10 }}><input type="checkbox" checked={f.medical} onChange={(e) => setF({ ...f, medical: e.target.checked })} /><span>{t("فيه معلومة طبية (لازم ممرض أو دكتور يراجعها)")}</span></label>}
          {dirty && <button className="btn btn-primary" disabled={busy || f.title.trim().length < 2 || f.body.trim().length < 2} onClick={saveText}>{busy ? t("بيحفظ...") : t("احفظ")}</button>}
          {!isNew && !dirty && (p.status === "idea" || p.status === "ready"
            ? <button className="btn btn-ghost btn-sm a-cancel" disabled={busy} onClick={() => save({ status: "skipped" }, t("اتشال من الخطة، وتقدر ترجّعه."))}>{t("مش هننزله")}</button>
            : <button className="btn btn-ghost btn-sm a-cancel" disabled={busy} onClick={() => save({ status: "idea" }, t("رجع مسودة."))}>{t("رجّعه مسودة")}</button>)}
        </div>
      </aside>
    </div>
  );
}
