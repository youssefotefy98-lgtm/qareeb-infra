"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "@/components/LangLink";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money, timeOnly } from "@/lib/format";
import { QUEUE_KIND, STAGES, VISIT_LABEL, ago, fromChat, queueHref, type QueueItem } from "@/lib/admin";
import { useQueue } from "@/components/admin/QueueContext";
import Icon from "@/components/admin/icons";
import { useT } from "@/components/I18n";
import { localeOf, pageLang } from "@/lib/i18n";

type Stats = Record<string, number | null>;
const LEVELS: { level: 1 | 2 | 3; title: string }[] = [
  { level: 3, title: "حالًا" }, { level: 2, title: "مستنيينك" }, { level: 1, title: "خلال اليوم" },
];
const SHOW = 6;

export default function AdminDashboard() {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const { queue, error: queueError, reload } = useQueue();
  const [s, setS] = useState<Stats | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<Record<number, boolean>>({});

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_dashboard");
    if (error) setError(errorText(error)); else { setS(data as Stats); setError(""); }
  }, [supabase]);
  useEffect(() => { load(); const id = setInterval(load, 60000); return () => clearInterval(id); }, [load]);

  async function closeComplaint(id: string) {
    if (!confirm(t("الشكوى اتحلت؟ هتتشال من القايمة."))) return;
    const { error } = await supabase.from("complaints").update({ status: "closed" }).eq("id", id);
    if (error) setError(errorText(error)); else reload();
  }

  async function closeChat(ref: string) {
    const { error } = await supabase.rpc("close_bot_handoff", { p_id: Number(ref) });
    if (error) setError(errorText(error)); else { setError(""); reload(); }
  }
  async function closeUrgent(ref: string) {
    if (!confirm(t("كلمت الأسرة والممرض واطمنت على المريض؟ التنبيه هيتشال من القايمة."))) return;
    const { error } = await supabase.rpc("close_patient_urgent", { p_visit: ref });
    if (error) setError(errorText(error)); else { setError(""); reload(); }
  }
  async function closeReading(ref: string) {
    if (!confirm(t("اتأكدت من القراءة وبلّغت أهل المريض؟ التنبيه هيتشال من القايمة."))) return;
    const { error } = await supabase.rpc("close_reading_alert", { p_visit: ref });
    if (error) setError(errorText(error)); else { setError(""); reload(); }
  }
  async function closeEarly(ref: string) {
    if (!confirm(t("راجعت سبب الإنهاء بدري ومبلغ الممرض وحساب العميل؟ التنبيه هيتشال من القايمة."))) return;
    const { error } = await supabase.rpc("close_shift_early", { p_visit: ref });
    if (error) setError(errorText(error)); else { setError(""); reload(); }
  }
  const closer = (i: QueueItem) => (i.kind === "shift_early" ? () => closeEarly(i.ref!) : i.kind === "patient_urgent" ? () => closeUrgent(i.ref!) : i.kind === "reading_alert" ? () => closeReading(i.ref!) : i.kind === "complaint" ? () => closeComplaint(i.ref!) : fromChat(i) ? () => closeChat(i.ref!) : undefined);

  const n = (k: string) => Number(s?.[k] ?? 0);
  const items = queue?.items || [];
  const now = items.filter((i) => i.level === 3).length, waiting = items.filter((i) => i.level === 2).length;
  const hour = Number(new Date().toLocaleString("en-US", { timeZone: "Africa/Cairo", hour: "numeric", hourCycle: "h23" }));
  const today = new Date().toLocaleDateString(localeOf(pageLang()), { timeZone: "Africa/Cairo", weekday: "long", day: "numeric", month: "long" });

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{hour >= 4 && hour < 12 ? t("صباح الخير") : t("مساء الخير")}</h1>
          <div className="muted">{today}</div>
        </div>
        <Link className="btn btn-primary" href="/admin/requests?new=1"><Icon name="plus" size={16} />{t("طلب جديد")}</Link>
      </div>
      {(error || queueError) && <div className="alert alert-danger" style={{ marginBottom: 12 }}>{error || queueError}</div>}

      <nav className="a-flow" aria-label={t("الطلبات المفتوحة حسب المرحلة")}>
        {all(STAGES).map((st) => (
          <Link key={st.key} href={`/admin/requests?stage=${st.key}`} className={queue?.stages[st.key] ? "" : "zero"}>
            <b>{queue ? queue.stages[st.key] || 0 : "·"}</b><span>{st.label}</span>
          </Link>
        ))}
      </nav>

      <div className="a-home">
        <section className="a-panel">
          <div className="a-panel-head">
            <h2>{t("محتاج منك دلوقتي")}</h2>
            {queue && <span className="muted small">{now + waiting === 0 ? t("مفيش حد مستنيك") : [now && t("{now} حالًا", { now }), waiting && t("{waiting} مستنيين", { waiting })].filter(Boolean).join(t("، "))}</span>}
          </div>
          {!queue && !queueError && <div className="empty">{t("بيحمّل...")}</div>}
          {queue && items.length === 0 && <div className="a-clear"><Icon name="check" size={26} /><b>{t("كله تمام")}</b><span>{t("أول ما طلب أو تحويل أو ممرض يحتاجك هيظهر هنا لوحده.")}</span></div>}
          {all(LEVELS).map(({ level, title }) => {
            const list = items.filter((i) => i.level === level);
            if (!list.length) return null;
            const shown = open[level] || level === 3 ? list : list.slice(0, SHOW);
            return (
              <div key={level} className={"a-q-group l" + level}>
                <h3>{title}</h3>
                {shown.map((i) => <Row key={i.kind + (i.ref || i.request_id)} i={i} onClose={closer(i)} />)}
                {shown.length < list.length && <button className="a-link" onClick={() => setOpen({ ...open, [level]: true })}>{t("اعرض الباقي ({x})", { x: list.length - shown.length })}</button>}
              </div>
            );
          })}
        </section>

        <div className="stack" style={{ gap: 16 }}>
          <section className="a-panel">
            <div className="a-panel-head"><h2>{t("زيارات النهارده")}</h2><Link href="/admin/live" className="small">{t("التتبع المباشر")}</Link></div>
            {queue && queue.today.length === 0 && <div className="muted a-pad">{t("مفيش زيارات متحددة النهارده.")}</div>}
            <ol className="a-day">
              {(queue?.today || []).map((v) => {
                const done = v.status === "completed", going = ["on_the_way", "arrived", "started"].includes(v.status);
                return (
                  <li key={v.id} className={done ? "done" : going ? "going" : ""}>
                    <time>{timeOnly(v.starts_at)}</time>
                    <Link href={`/admin/requests?r=${v.request_id}`}><b>{v.patient}</b><span>{t(v.service)} · {v.nurse || t("من غير ممرض")}</span></Link>
                    <span className="small">{all(VISIT_LABEL)[v.status] || v.status}</span>
                  </li>
                );
              })}
            </ol>
            <div className="a-panel-foot">{t("ممرضين متاحين النهارده:")}{" "}<b>{n("nurses_available_today")}</b>{" "}{t("من {x}", { x: n("nurses_active") })}</div>
          </section>

          <section className="a-panel">
            <div className="a-panel-head"><h2>{t("الفلوس الشهر ده")}</h2><Link href="/admin/reports" className="small">{t("التقارير")}</Link></div>
            <div className="a-money">
              <div><span>{t("صافي {brand}")}</span><b>{money(n("month_company"))}</b><small>{t("من إيراد {x}، و{x2} طلب خلص", { x: money(n("month_revenue")), x2: n("month_completed") })}</small></div>
              <dl>
                <dt>{t("لسه عند العملاء")}</dt><dd>{money(n("unpaid_invoices"))}</dd>
                <dt>{t("مستحقات الممرضين")}</dt><dd>{money(n("payouts_open"))}</dd>
                <dt>{t("عمولات الشركاء")}</dt><dd>{money(n("commissions_owed"))}</dd>
                <dt>{t("تقييم العملاء")}</dt><dd>{s?.rating_avg ? t("{rating_avg} من 5", { rating_avg: s.rating_avg }) : t("لسه مفيش")}</dd>
              </dl>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}

function Row({ i, onClose }: { i: QueueItem; onClose?: () => void }) {
  const { t, all } = useT();
  const k = all(QUEUE_KIND)[i.kind] || { label: i.kind, action: t("افتح") };
  const detail = k.detail ? k.detail(i) : i.detail;
  const chat = fromChat(i), href = queueHref(i), cls = "btn btn-sm" + (i.level === 3 ? " btn-primary" : "");
  return (
    <div className="a-q-row">
      <div className="a-q-text">
        <b>{k.label}</b>
        <span>{i.code ? `#${i.code} · ` : ""}<bdi>{t(i.title)}</bdi>{detail ? ` · ${t(detail)}` : ""}</span>
      </div>
      <span className="a-q-time">{ago(i.since)}</span>
      <div className="a-q-act">
        {i.phone && <a className="a-icon-btn" href={`tel:${i.phone}`} aria-label={t("كلم {title}", { title: i.title })} title={i.phone}><Icon name="phone" size={16} /></a>}
        {onClose && <button className="btn btn-sm" onClick={onClose}>{chat ? t("خلص##done") : ["patient_urgent", "reading_alert", "shift_early"].includes(i.kind) ? t("اتابعت") : t("اتحلت")}</button>}
        {chat ? href && <a className={cls} href={href} target="_blank" rel="noreferrer">{k.action}</a>
          : (!onClose || i.request_id) && <Link className={cls} href={href}>{k.action}</Link>}
      </div>
    </div>
  );
}
