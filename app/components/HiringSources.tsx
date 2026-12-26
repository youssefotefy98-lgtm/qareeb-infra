"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { SITE_URL } from "@/lib/site";
import { HIRE_SOURCES, sourceGroup } from "@/lib/team";
import { useT } from "@/components/I18n";

type Row = { source: string; applied: number; interviewed: number; activated: number; five_visits: number; still_working: number };

/** Which source brings people who stay, and a separate application link for each place we post */
export default function HiringSources() {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [days, setDays] = useState(90);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [src, setSrc] = useState("fb-group");
  const [detail, setDetail] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let live = true;
    supabase.rpc("hiring_sources", { p_days: days }).then(({ data, error }: { data: Row[] | null; error: unknown }) => {
      if (!live) return;
      if (error) setError(errorText(error)); else { setRows(data || []); setError(""); }
    });
    return () => { live = false; };
  }, [supabase, days]);
  const tag = detail.trim().replace(/[\s:]+/g, "-");
  const link = `${SITE_URL}/join?src=${encodeURIComponent(src + (tag ? ":" + tag : ""))}`;

  return (
    <div className="stack" style={{ gap: 16 }}>
      <section className="card card-pad stack">
        <h2>{t("لينك لكل مكان بتنشر فيه")}</h2>
        <div className="small muted">{t("كل جروب أو معهد ليه لينك لوحده، عشان تعرف مين جاب ناس بتكمّل معانا فعلًا.")}</div>
        <div className="grid-2">
          <div className="field"><label htmlFor="hs-src">{t("هتنشر فين؟")}</label>
            <select id="hs-src" className="select" value={src} onChange={(e) => { setSrc(e.target.value); setCopied(false); }}>
              {all(HIRE_SOURCES).filter((s) => !["referral", "friend"].includes(s.key)).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></div>
          <div className="field"><label htmlFor="hs-detail">{t("اسمه (اختياري)")}</label>
            <input id="hs-detail" className="input" value={detail} maxLength={40} onChange={(e) => { setDetail(e.target.value); setCopied(false); }} placeholder={t("مثلاً: تمريض الجيزة")} /></div>
        </div>
        <div className="row">
          <code className="ltr hs-link">{link}</code>
          <button className="btn btn-primary btn-sm" onClick={() => { navigator.clipboard.writeText(link); setCopied(true); }}>{copied ? t("اتنسخ ✓") : t("انسخ اللينك")}</button>
        </div>
      </section>
      <section className="a-panel">
        <div className="a-panel-head"><h2>{t("أنهي مصدر بيجيب ناس بتكمّل؟")}</h2>
          <div className="a-seg" role="group" aria-label={t("الفترة")}>{[30, 90, 365].map((d) => <button key={d} aria-pressed={days === d} onClick={() => setDays(d)}>{d === 365 ? t("سنة") : t("{d} يوم", { d })}</button>)}</div></div>
        {error && <div className="alert alert-danger" style={{ margin: 12 }}>{error}</div>}
        <div style={{ overflowX: "auto" }}><table className="table">
          <thead><tr><th>{t("المصدر")}</th><th>{t("قدّموا")}</th><th>{t("عدّوا الإنترفيو")}</th><th>{t("اتفعلوا")}</th><th>{t("كمّلوا 5 زيارات")}</th><th>{t("لسه شغالين")}</th></tr></thead>
          <tbody>
            {rows?.length === 0 && <tr><td colSpan={6} className="empty">{t("مفيش تقديمات في الفترة دي")}</td></tr>}
            {rows?.map((r) => <tr key={r.source}><td><b>{sourceGroup(r.source)}</b></td><td>{r.applied}</td><td>{r.interviewed}</td><td>{r.activated}</td><td>{r.five_visits}</td><td><b>{r.still_working}</b></td></tr>)}
          </tbody>
        </table></div>
        <div className="a-panel-foot">{t("ركّز وقتك على المصدر اللي آخر عمودين فيه أعلى، مش اللي بيجيب تقديمات أكتر. «لسه شغالين» يعني عنده زيارة في آخر 30 يوم أو جاية.")}</div>
      </section>
    </div>
  );
}
