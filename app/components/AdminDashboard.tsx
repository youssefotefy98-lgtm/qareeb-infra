"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money, timeOnly } from "@/lib/format";
import { QUEUE_KIND, STAGES, VISIT_LABEL, ago, fromChat, queueHref, type QueueItem } from "@/lib/admin";
import { useQueue } from "@/components/admin/QueueContext";
import Icon from "@/components/admin/icons";
import { BRAND } from "@/lib/site";

type Stats = Record<string, number | null>;
const LEVELS: { level: 1 | 2 | 3; title: string }[] = [
  { level: 3, title: "حالًا" }, { level: 2, title: "مستنيينك" }, { level: 1, title: "خلال اليوم" },
];
const SHOW = 6;

export default function AdminDashboard() {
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
    if (!confirm("الشكوى اتحلت؟ هتتشال من القايمة.")) return;
    const { error } = await supabase.from("complaints").update({ status: "closed" }).eq("id", id);
    if (error) setError(errorText(error)); else reload();
  }

  async function closeChat(ref: string) {
    const { error } = await supabase.rpc("close_bot_handoff", { p_id: Number(ref) });
    if (error) setError(errorText(error)); else { setError(""); reload(); }
  }
  async function closeUrgent(ref: string) {
    if (!confirm("كلمت الأسرة والممرض واطمنت على المريض؟ التنبيه هيتشال من القايمة.")) return;
    const { error } = await supabase.rpc("close_patient_urgent", { p_visit: ref });
    if (error) setError(errorText(error)); else { setError(""); reload(); }
  }
  async function closeReading(ref: string) {
    if (!confirm("اتأكدت من القراءة وبلّغت أهل المريض؟ التنبيه هيتشال من القايمة.")) return;
    const { error } = await supabase.rpc("close_reading_alert", { p_visit: ref });
    if (error) setError(errorText(error)); else { setError(""); reload(); }
  }
  async function closeEarly(ref: string) {
    if (!confirm("راجعت سبب الإنهاء بدري ومبلغ الممرض وحساب العميل؟ التنبيه هيتشال من القايمة.")) return;
    const { error } = await supabase.rpc("close_shift_early", { p_visit: ref });
    if (error) setError(errorText(error)); else { setError(""); reload(); }
  }
  const closer = (i: QueueItem) => (i.kind === "shift_early" ? () => closeEarly(i.ref!) : i.kind === "patient_urgent" ? () => closeUrgent(i.ref!) : i.kind === "reading_alert" ? () => closeReading(i.ref!) : i.kind === "complaint" ? () => closeComplaint(i.ref!) : fromChat(i) ? () => closeChat(i.ref!) : undefined);

  const n = (k: string) => Number(s?.[k] ?? 0);
  const items = queue?.items || [];
  const now = items.filter((i) => i.level === 3).length, waiting = items.filter((i) => i.level === 2).length;
  const hour = Number(new Date().toLocaleString("en-US", { timeZone: "Africa/Cairo", hour: "numeric", hourCycle: "h23" }));
  const today = new Date().toLocaleDateString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", weekday: "long", day: "numeric", month: "long" });

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{hour >= 4 && hour < 12 ? "صباح الخير" : "مساء الخير"}</h1>
          <div className="muted">{today}</div>
        </div>
        <Link className="btn btn-primary" href="/admin/requests?new=1"><Icon name="plus" size={16} />طلب جديد</Link>
      </div>
      {(error || queueError) && <div className="alert alert-danger" style={{ marginBottom: 12 }}>{error || queueError}</div>}

      <nav className="a-flow" aria-label="الطلبات المفتوحة حسب المرحلة">
        {STAGES.map((st) => (
          <Link key={st.key} href={`/admin/requests?stage=${st.key}`} className={queue?.stages[st.key] ? "" : "zero"}>
            <b>{queue ? queue.stages[st.key] || 0 : "·"}</b><span>{st.label}</span>
          </Link>
        ))}
      </nav>

      <div className="a-home">
        <section className="a-panel">
          <div className="a-panel-head">
            <h2>محتاج منك دلوقتي</h2>
            {queue && <span className="muted small">{now + waiting === 0 ? "مفيش حد مستنيك" : [now && `${now} حالًا`, waiting && `${waiting} مستنيين`].filter(Boolean).join("، ")}</span>}
          </div>
          {!queue && !queueError && <div className="empty">بيحمّل...</div>}
          {queue && items.length === 0 && <div className="a-clear"><Icon name="check" size={26} /><b>كله تمام</b><span>أول ما طلب أو تحويل أو ممرض يحتاجك هيظهر هنا لوحده.</span></div>}
          {LEVELS.map(({ level, title }) => {
            const list = items.filter((i) => i.level === level);
            if (!list.length) return null;
            const shown = open[level] || level === 3 ? list : list.slice(0, SHOW);
            return (
              <div key={level} className={"a-q-group l" + level}>
                <h3>{title}</h3>
                {shown.map((i) => <Row key={i.kind + (i.ref || i.request_id)} i={i} onClose={closer(i)} />)}
                {shown.length < list.length && <button className="a-link" onClick={() => setOpen({ ...open, [level]: true })}>اعرض الباقي ({list.length - shown.length})</button>}
              </div>
            );
          })}
        </section>

        <div className="stack" style={{ gap: 16 }}>
          <section className="a-panel">
            <div className="a-panel-head"><h2>زيارات النهارده</h2><Link href="/admin/live" className="small">التتبع المباشر</Link></div>
            {queue && queue.today.length === 0 && <div className="muted a-pad">مفيش زيارات متحددة النهارده.</div>}
            <ol className="a-day">
              {(queue?.today || []).map((v) => {
                const done = v.status === "completed", going = ["on_the_way", "arrived", "started"].includes(v.status);
                return (
                  <li key={v.id} className={done ? "done" : going ? "going" : ""}>
                    <time>{timeOnly(v.starts_at)}</time>
                    <Link href={`/admin/requests?r=${v.request_id}`}><b>{v.patient}</b><span>{v.service} · {v.nurse || "من غير ممرض"}</span></Link>
                    <span className="small">{VISIT_LABEL[v.status] || v.status}</span>
                  </li>
                );
              })}
            </ol>
            <div className="a-panel-foot">ممرضين متاحين النهارده: <b>{n("nurses_available_today")}</b> من {n("nurses_active")}</div>
          </section>

          <section className="a-panel">
            <div className="a-panel-head"><h2>الفلوس الشهر ده</h2><Link href="/admin/reports" className="small">التقارير</Link></div>
            <div className="a-money">
              <div><span>صافي {BRAND.ar}</span><b>{money(n("month_company"))}</b><small>من إيراد {money(n("month_revenue"))}، و{n("month_completed")} طلب خلص</small></div>
              <dl>
                <dt>لسه عند العملاء</dt><dd>{money(n("unpaid_invoices"))}</dd>
                <dt>مستحقات الممرضين</dt><dd>{money(n("payouts_open"))}</dd>
                <dt>عمولات الشركاء</dt><dd>{money(n("commissions_owed"))}</dd>
                <dt>تقييم العملاء</dt><dd>{s?.rating_avg ? `${s.rating_avg} من 5` : "لسه مفيش"}</dd>
              </dl>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}

function Row({ i, onClose }: { i: QueueItem; onClose?: () => void }) {
  const k = QUEUE_KIND[i.kind] || { label: i.kind, action: "افتح" };
  const detail = k.detail ? k.detail(i) : i.detail;
  const chat = fromChat(i), href = queueHref(i), cls = "btn btn-sm" + (i.level === 3 ? " btn-primary" : "");
  return (
    <div className="a-q-row">
      <div className="a-q-text">
        <b>{k.label}</b>
        <span>{i.code ? `#${i.code} · ` : ""}{i.title}{detail ? ` · ${detail}` : ""}</span>
      </div>
      <span className="a-q-time">{ago(i.since)}</span>
      <div className="a-q-act">
        {i.phone && <a className="a-icon-btn" href={`tel:${i.phone}`} aria-label={`كلم ${i.title}`} title={i.phone}><Icon name="phone" size={16} /></a>}
        {onClose && <button className="btn btn-sm" onClick={onClose}>{chat ? "خلص" : ["patient_urgent", "reading_alert", "shift_early"].includes(i.kind) ? "اتابعت" : "اتحلت"}</button>}
        {chat ? href && <a className={cls} href={href} target="_blank" rel="noreferrer">{k.action}</a>
          : (!onClose || i.request_id) && <Link className={cls} href={href}>{k.action}</Link>}
      </div>
    </div>
  );
}
