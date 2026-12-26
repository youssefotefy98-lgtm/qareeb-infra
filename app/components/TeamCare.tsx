"use client";

import ShiftDropouts from "@/components/ShiftDropouts";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { CATEGORY_SHORT } from "@/lib/hiring";
import { dateTime, errorText, waLink } from "@/lib/format";
import { REASONS } from "@/lib/team";
import Icon from "@/components/admin/icons";
import { useT } from "@/components/I18n";
import { tr, inArabic, pageLang } from "@/lib/i18n";

type Row = {
  nurse_id: string; full_name: string; phone: string; gender: string | null; category: string; since: string;
  visits_total: number; visits_30: number; last_visit: string | null; next_visit: string | null; days_next_7: number;
  offers_30: number; accepted_30: number; late_30: number; rating: number | null;
  pulse: number | null; pulse_comment: string | null; pulse_at: string | null; contact_at: string | null; contact_note: string | null; reasons: string[];
};
type Gap = { zone: string; category: string; ready: number; women: number; free_this_week: number; requests_30: number; nobody_30: number };
type Contact = { id: number; at: string; note: string | null; reasons: string[] };

const ORDER = Object.keys(REASONS);
const CHIP = { danger: "chip-danger", warning: "chip-warning", info: "chip-info" } as const;
const KIND: Record<string, string> = { specialist: "شغل أخصائي", technician: "شغل ممرض", aide: "شغل مساعد" };
const daysAgo = (v: string) => Math.max(0, Math.floor((Date.now() - new Date(v).getTime()) / 86400000));
const english = () => pageLang() === "en";
const ago = (v: string | null) => {
  if (!v) return tr("لسه");
  const d = daysAgo(v);
  return d === 0 ? tr("النهارده") : d === 1 ? tr("امبارح") : english() ? `${d} days ago` : d === 2 ? "من يومين" : d <= 10 ? `من ${d} أيام` : `من ${d} يوم`;   // Arabic only
};
const since = (v: string) => (daysAgo(v) === 0 ? tr("من النهارده") : daysAgo(v) === 1 ? tr("من امبارح") : english() ? `for ${daysAgo(v)} days` : ago(v));
const count = (n: number, one: string, two: string, few: string) => (n === 1 ? one : n === 2 ? two : n >= 3 && n <= 10 ? `${n} ${few}` : `${n} ${one}`);
const visits = (n: number) => (n === 0 ? tr("مفيش زيارات") : n === 1 ? tr("زيارة واحدة") : english() ? `${n} visits` : count(n, "زيارة", "زيارتين", "زيارات"));
const days = (n: number) => (n === 0 ? tr("ماسجلش أيام") : n === 1 ? tr("يوم واحد") : english() ? `${n} days` : count(n, "يوم", "يومين", "أيام"));

/** Who in the team needs a call now and why, how everyone is doing, and where we are short */
export default function TeamCare() {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [gaps, setGaps] = useState<Gap[]>([]);
  const [view, setView] = useState<"care" | "all" | "drops" | "gaps">("care");
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([supabase.rpc("team_care"), supabase.rpc("team_capacity")]);
    const e = a.error || b.error;
    setError(e ? errorText(e) : "");
    if (!a.error) setRows((a.data as Row[]) || []);
    if (!b.error) setGaps((b.data as Gap[]) || []);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  const everyone = rows || [];
  const care = useMemo(() => (rows || []).filter((r) => r.reasons.length)
    .sort((x, y) => ORDER.indexOf(x.reasons[0]) - ORDER.indexOf(y.reasons[0]) || x.full_name.localeCompare(y.full_name, "ar")), [rows]);
  const working = everyone.filter((r) => r.visits_30 > 0).length;
  const asked = everyone.filter((r) => r.pulse !== null && r.pulse_at && daysAgo(r.pulse_at) <= 60);
  const happy = asked.filter((r) => Number(r.pulse) >= 9).length;
  const opened = everyone.find((r) => r.nurse_id === openId) || null;
  const list = view === "care" ? care : everyone;

  return (
    <>
      <div className="page-head">
        <div><h1>{t("متابعة الفريق")}</h1><div className="muted small">{t("مين محتاج مكالمة دلوقتي وليه، وفين محتاجين نوظّف")}</div></div>
        <div className="a-seg" role="group" aria-label={t("العرض")}>
          {([["care", t("محتاجين مكالمة{x}", { x: rows ? ` (${care.length})` : "" })], ["all", t("كل الفريق")], ["drops", t("رجعوا في شيفت")], ["gaps", t("نوظّف فين")]] as const).map(([k, l]) => <button key={k} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}
        </div>
      </div>
      {error && <div className="alert alert-danger" style={{ marginBottom: 12 }}>{error}</div>}
      {rows && view !== "gaps" && view !== "drops" && (
        <div className="a-figures" style={{ marginBottom: 14 }}>
          <div><span>{t("الفريق المتفعل")}</span><b>{everyone.length}</b><small>{t("{length} ستات", { length: everyone.filter((r) => r.gender === "female").length })}</small></div>
          <div><span>{t("اشتغلوا آخر 30 يوم")}</span><b>{working}</b><small>{everyone.length ? t("{x}% من الفريق", { x: Math.round((100 * working) / everyone.length) }) : "—"}</small></div>
          <div><span>{t("متاحين الأسبوع ده")}</span><b>{everyone.filter((r) => r.days_next_7 > 0).length}</b><small>{t("سجّلوا يوم على الأقل")}</small></div>
          <div><span>{t("يرشّحوا الشغل معانا لزميل")}</span><b>{asked.length ? t("{happy} من {length}", { happy, length: asked.length }) : "—"}</b><small>{asked.length ? t("ادّونا 9 أو 10") : t("لسه محدش رد على السؤال الشهري")}</small></div>
        </div>
      )}

      {view === "gaps" ? <Gaps rows={gaps} /> : view === "drops" ? <ShiftDropouts /> : (
        <div className="a-rows">
          {rows === null && !error && <div className="card empty">{t("بيحمّل...")}</div>}
          {rows !== null && list.length === 0 && <div className="card empty">{everyone.length === 0 ? t("لسه مفيش حد اتفعل في الفريق") : t("مفيش حد محتاج مكالمة دلوقتي ✓")}</div>}
          {list.map((r) => (
            <button key={r.nurse_id} className={"a-row" + (r.nurse_id === openId ? " selected" : "")} onClick={() => setOpenId(r.nurse_id)}>
              <span><b>{r.full_name}</b><small>{t("{x} · معانا {since}", { x: all(CATEGORY_SHORT)[r.category], since: since(r.since) })}</small></span>
              <span><small>{visits(r.visits_total)}{r.last_visit ? t(" · آخرها {last_visit}", { last_visit: ago(r.last_visit) }) : ""}</small><small>{r.next_visit ? t("الجاية {next_visit}", { next_visit: dateTime(r.next_visit) }) : r.days_next_7 ? t("متاح {days_next_7} الأسبوع ده", { days_next_7: days(r.days_next_7) }) : t("ماسجلش أيام الأسبوع ده")}</small></span>
              <span className="a-row-end tc-why">
                {r.reasons.length ? r.reasons.map((k) => <i key={k} className={"chip " + CHIP[all(REASONS)[k].tone]}>{all(REASONS)[k].label}</i>)
                  : <i className="chip">{r.contact_at && daysAgo(r.contact_at) < 14 ? t("اتكلمنا معاه {contact_at}", { contact_at: ago(r.contact_at) }) : t("تمام")}</i>}
              </span>
            </button>
          ))}
        </div>
      )}
      {opened && <CareDrawer key={opened.nurse_id} r={opened} onClose={() => setOpenId(null)} onSaved={() => { setOpenId(null); load(); }} />}
    </>
  );
}

function CareDrawer({ r, onClose, onSaved }: { r: Row; onClose: () => void; onSaved: () => void }) {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [log, setLog] = useState<Contact[]>([]);
  const first = r.full_name.split(" ")[0];
  const top = r.reasons[0] ? all(REASONS)[r.reasons[0]] : null;
  useEffect(() => {
    supabase.from("nurse_contacts").select("id, at, note, reasons").eq("nurse_id", r.nurse_id).order("at", { ascending: false }).limit(10)
      .then(({ data }: { data: Contact[] | null }) => setLog(data || []));
  }, [supabase, r.nurse_id]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".a-search, .backdrop")) onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  async function save() {
    setBusy(true); setError("");
    const { error } = await supabase.rpc("log_nurse_contact", { p_nurse: r.nurse_id, p_reasons: r.reasons, p_note: note || null });
    setBusy(false);
    if (error) setError(errorText(error)); else onSaved();
  }

  return (
    <div className="a-drawer-back" onClick={onClose}>
      <aside className="a-drawer" role="dialog" aria-modal="true" aria-label={r.full_name} onClick={(e) => e.stopPropagation()}>
        <header className="a-drawer-head">
          <div><h2>{r.full_name}</h2><div className="muted">{t("{x} · معانا {since} ·", { x: all(CATEGORY_SHORT)[r.category], since: since(r.since) })}{" "}<bdi className="ltr">{r.phone}</bdi></div></div>
          <button className="a-icon-btn" onClick={onClose} aria-label={t("قفل")}><Icon name="close" /></button>
        </header>
        <div className="a-drawer-body">
          {r.reasons.map((k) => <section key={k} className="a-next"><h3>{all(REASONS)[k].label}</h3><p>{all(REASONS)[k].ask}</p></section>)}
          {r.pulse !== null && (
            <section><h3 className="section-title">{t("آخر رأي منه")}</h3>
              <div>{t("{pulse} من 10", { pulse: r.pulse })}{" "}<span className="muted">· {ago(r.pulse_at)}</span></div>{r.pulse_comment && <p style={{ margin: "4px 0 0" }}>«{r.pulse_comment}»</p>}</section>
          )}
          <div className="row">
            <a className="btn btn-primary" href={waLink(r.phone, top ? top.text(first) : inArabic("أهلاً {first} 👋 معاك {brand}. حابب أطمن عليك وعلى الشغل معانا.", { first })) || "#"} target="_blank" rel="noreferrer"><Icon name="chat" size={16} />{t("ابدأ كلام على واتساب")}</a>
            <a className="btn" href={`tel:${r.phone}`}><Icon name="phone" size={16} />{t("كلمه")}</a>
          </div>
          <div className="field"><label htmlFor="tc-note">{t("قالك إيه؟ واتفقتوا على إيه؟")}</label>
            <textarea id="tc-note" className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("مثلاً: عايز طلبات في المعادي بس، وهيسجل أيام من الأحد")} /></div>
          {error && <div className="alert alert-danger">{error}</div>}
          <button className="btn" disabled={busy} onClick={save}>{busy ? t("بيتسجل...") : t("سجّل إننا اتكلمنا")}</button>
          <div className="muted small">{t("بعد التسجيل هيخرج من القايمة 14 يوم، إلا لو جاله تقييم ضعيف جديد أو قال إنه مش مبسوط.")}</div>
          <section><h3 className="section-title">{t("آخر 30 يوم")}</h3>
            <dl className="kv">
              <dt>{t("زيارات خلصت")}</dt><dd>{r.visits_30}</dd>
              <dt>{t("وافق على")}</dt><dd>{r.offers_30 ? t("{accepted_30} من {offers_30} طلب", { accepted_30: r.accepted_30, offers_30: r.offers_30 }) : t("ماوصلوش طلبات")}</dd>
              <dt>{t("اتأخر")}</dt><dd>{r.late_30 ? (r.late_30 === 1 ? t("مرة") : r.late_30 === 2 ? t("مرتين") : t("{late_30} مرات", { late_30: r.late_30 })) : t("لأ")}</dd>
              <dt>{t("تقييم العملاء")}</dt><dd>{r.rating ?? t("لسه")}</dd>
              <dt>{t("مسجّل الأسبوع ده")}</dt><dd>{days(r.days_next_7)}</dd>
            </dl></section>
          {log.length > 0 && (
            <section><h3 className="section-title">{t("اتكلمنا قبل كده")}</h3>
              {log.map((c) => <div key={c.id} className="tc-log"><b>{dateTime(c.at)}</b><span className="muted">{c.reasons.map((k) => all(REASONS)[k]?.label).filter(Boolean).join(t("، "))}</span>{c.note && <p>{c.note}</p>}</div>)}</section>
          )}
        </div>
      </aside>
    </div>
  );
}

function Gaps({ rows }: { rows: Gap[] }) {
  const { t, all } = useT();
  const say = (g: Gap) => (g.nobody_30 > 0 ? { text: t("وظّف هنا الأول"), cls: "chip-danger" } : g.requests_30 > 0 && g.ready < 2 ? { text: t("محتاج احتياطي"), cls: "chip-warning" }
    : g.ready === 0 ? { text: t("مفيش حد"), cls: "chip-warning" } : { text: t("ماشي"), cls: "" });
  return (
    <section className="a-panel">
      <div style={{ overflowX: "auto" }}><table className="table">
        <thead><tr><th>{t("المنطقة")}</th><th>{t("نوع الشغل")}</th><th>{t("جاهزين")}</th><th>{t("منهم ستات")}</th><th>{t("متاحين الأسبوع ده")}</th><th>{t("طلبات آخر 30 يوم")}</th><th>{t("محدش وافق عليها")}</th><th></th></tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={8} className="empty">{t("مفيش مناطق شغالة")}</td></tr>}
          {rows.map((g) => { const s = say(g); return <tr key={g.zone + g.category}><td><b>{t(g.zone)}</b></td><td>{all(KIND)[g.category]}</td><td>{g.ready}</td><td>{g.women}</td><td>{g.free_this_week}</td><td>{g.requests_30}</td><td className={g.nobody_30 ? "a-bad" : ""}>{g.nobody_30}</td><td><i className={"chip " + s.cls}>{s.text}</i></td></tr>; })}
        </tbody>
      </table></div>
      <div className="a-panel-foot">{t("الأخصائي بيتحسب في شغل الممرض والمساعد كمان، زي ما الطلبات بتتوزع.")}</div>
    </section>
  );
}
