"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { whenText } from "@/lib/admin";
import { CONDITION, CONDITION_CHIP, type Vitals } from "@/lib/report";
import { workedText } from "@/lib/journey";
import ReportBody from "@/components/ReportBody";
import VitalsChart, { type Reading } from "@/components/VitalsChart";
import { useT } from "@/components/I18n";

type Report = {
  id: string; vitals: Vitals | null; medications: { name: string }[] | null; notes: string | null; condition: string | null;
  private_note: string | null; photo_paths: string[]; recorded_at: string;
};
type Row = {
  id: string; status: string; session_no: number | null; starts_at: string; started_at: string | null; ended_at: string | null; nurses: { full_name: string } | null; shift_reports: Report[];
  handovers: { condition: string; next_nurse_todo: string; supplies_low: string[] } | null;
};

/** What the nurses wrote after each visit: the family's report, plus the photos and the note for management */
export default function ReportsTab({ requestId, patientId, sessions, stamp }: { requestId: string; patientId?: string; sessions: number; stamp: string }) {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [history, setHistory] = useState<Reading[]>([]);

  // the chart follows the patient, across all their requests
  useEffect(() => {
    if (!patientId) return;
    supabase.from("visits").select("starts_at, requests!inner(patient_id), shift_reports!inner(vitals, recorded_at)")
      .eq("requests.patient_id", patientId).order("starts_at", { ascending: false }).limit(90)
      .then(({ data, error }: { data: unknown; error: unknown }) => {
        if (error) { setError(errorText(error)); return; }
        setHistory(((data as { starts_at: string; shift_reports: { vitals: Vitals | null; recorded_at: string }[] }[]) || [])
          .map((v) => ({ at: v.starts_at, vitals: [...v.shift_reports].sort((a, b) => b.recorded_at.localeCompare(a.recorded_at))[0]?.vitals ?? null })));
      });
  }, [supabase, patientId, stamp]);

  useEffect(() => {
    supabase.from("visits")
      .select("id, status, session_no, starts_at, started_at, ended_at, nurses!visits_nurse_id_fkey(full_name), handovers(condition, next_nurse_todo, supplies_low), shift_reports(id, vitals, medications, notes, condition, private_note, photo_paths, recorded_at)")
      .eq("request_id", requestId).order("starts_at", { ascending: false })
      .then(async ({ data, error }: { data: unknown; error: unknown }) => {
        if (error) { setError(errorText(error)); return; }
        // sent twice after a bad connection: the last one counts
        const list = ((data as Row[]) || []).map((v) => ({ ...v, shift_reports: [...v.shift_reports].sort((a, b) => b.recorded_at.localeCompare(a.recorded_at)).slice(0, 1) }));
        setRows(list.filter((v) => v.shift_reports.length || v.status === "completed"));
        const paths = list.flatMap((v) => v.shift_reports.flatMap((x) => x.photo_paths || []));
        if (!paths.length) return;
        const { data: signed, error: e } = await supabase.storage.from("visit-photos").createSignedUrls(paths, 3600);
        if (e) setError(t("الصور مافتحتش: ") + errorText(e));
        setPhotos(Object.fromEntries(((signed || []) as { path: string | null; signedUrl: string }[]).filter((x) => x.path && x.signedUrl).map((x) => [x.path!, x.signedUrl])));
      });
  }, [supabase, requestId, stamp]);

  if (error && !rows) return <div className="alert alert-danger">{error}</div>;
  if (!rows) return <div className="muted">{t("بيحمّل...")}</div>;
  if (!rows.length) return <div className="muted">{t("لسه مفيش تقارير. التقرير بيظهر هنا أول ما الممرض يحفظه.")}</div>;
  return (
    <>
      {error && <div className="alert alert-danger">{error}</div>}
      <VitalsChart readings={history} title={t("قياسات المريض")} sub={t("من كل زياراته مع {brand}، مش الطلب ده بس.")} />
      {rows.map((v) => {
        const r = v.shift_reports[0], h = v.handovers, condition = r?.condition || h?.condition;
        return (
          <section key={v.id} className="a-report">
            <div className="row-between">
              <div><b>{v.nurses?.full_name || t("من غير ممرض")}</b><div className="muted small">{sessions > 1 && v.session_no ? t("جلسة {session_no} · ", { session_no: v.session_no }) : ""}{whenText(v.starts_at)}</div>{v.started_at && <div className="small">{workedText(v.started_at, v.ended_at)}</div>}</div>
              {condition && <span className={"chip " + (CONDITION_CHIP[condition] || "")}>{t("الحالة {x}", { x: all(CONDITION)[condition] || condition })}</span>}
            </div>
            {!r ? <div className="muted small">{t("الزيارة اتقفلت من غير تقرير.")}</div> : <>
              {r.private_note && <div className="alert alert-warning"><b>{t("للإدارة بس:")}</b> {r.private_note}</div>}
              <ReportBody vitals={r.vitals} medications={(r.medications || []).map((m) => m.name)} notes={r.notes} />
              {r.photo_paths?.length > 0 && <div className="report-photos">{r.photo_paths.map((p, i) => photos[p]
                ? <a key={p} href={photos[p]} target="_blank" rel="noreferrer"><img src={photos[p]} alt={t("صورة {x} من التقرير", { x: i + 1 })} /></a>
                : <span key={p} className="muted small">{t("صورة {x}", { x: i + 1 })}</span>)}</div>}
              {!r.condition && <div className="muted small">{t("التقرير ده اتكتب قبل ما الأهل يبقوا بيشوفوا التقارير، فمش ظاهر عندهم.")}</div>}
            </>}
            {h && <div className="small"><b>{t("المطلوب من الممرض الجاي:")}</b> {h.next_nurse_todo}{h.supplies_low?.length > 0 && <><br /><b>{t("مستلزمات قربت تخلص:")}</b> {h.supplies_low.join(t("، "))}</>}</div>}
          </section>
        );
      })}
      <div className="muted small">{t("الأهل بيشوفوا القياسات والعلاج والملاحظات والحالة. الصور وملاحظة الإدارة عندك هنا بس.")}</div>
    </>
  );
}
