"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "@/components/LangLink";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import { whenText } from "@/lib/admin";
import { useT } from "@/components/I18n";
import { tr } from "@/lib/i18n";

type Drop = {
  id: string; nurse_id: string; kind: "backed_out" | "no_show" | "replaced"; at: string; starts_at: string; was_confirmed: boolean; was_moving: boolean;
  reason: string | null; note: string | null; excused: boolean | null; occurrence: number | null; points_listed: number; amount: number; pause_until: string | null; pause_hold: boolean;
  nurses: { full_name: string; phone: string; paused_until: string | null; paused_hold: boolean; penalty_terms_at: string | null } | null;
  visits: { request_id: string; requests: { code: number; patients: { full_name: string } | null } | null } | null;
};
const KIND = { backed_out: "اعتذر", no_show: "ماراحش", replaced: "ماتحركش واتبدّل" };
const REASON: Record<string, string> = { sick: "تعب أو مرض", family: "ظرف عائلي", transport: "مواصلات", busy: "ارتباط تاني", other: "سبب تاني" };
/** How long before the visit it happened */
function notice(d: Drop) {
  const h = Math.round((new Date(d.starts_at).getTime() - new Date(d.at).getTime()) / 3600000);
  return h < 0 ? tr("بعد الميعاد") : h < 1 ? tr("قبلها بأقل من ساعة") : h === 1 ? tr("قبلها بساعة") : h === 2 ? tr("قبلها بساعتين") : h <= 10 ? tr("قبلها بـ {h} ساعات", { h }) : h < 48 ? tr("قبلها بـ {h} ساعة", { h }) : tr("قبلها بـ {x} أيام", { x: Math.round(h / 24) });
}

/** Who went back on a visit. Management says whether there was a good excuse; the policy follows from that by itself. */
export default function ShiftDropouts() {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Drop[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("shift_dropouts")
      .select("id, nurse_id, kind, at, starts_at, was_confirmed, was_moving, reason, note, excused, occurrence, points_listed, amount, pause_until, pause_hold, nurses(full_name, phone, paused_until, paused_hold, penalty_terms_at), visits(request_id, requests(code, patients(full_name)))")
      .order("at", { ascending: false }).limit(100);
    if (error) setError(errorText(error)); else setRows((data as unknown as Drop[]) || []);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  async function run(id: string, fn: string, args: Record<string, unknown>) {
    setBusy(id); setError("");
    const { error } = await supabase.rpc(fn, args);
    setBusy(null);
    if (error) setError(errorText(error)); else load();
  }

  const paused = [...new Map((rows || []).filter((d) => d.nurses && (d.nurses.paused_hold || (d.nurses.paused_until && new Date(d.nurses.paused_until).getTime() > Date.now()))).map((d) => [d.nurse_id, d])).values()];
  const list = [...(rows || [])].sort((a, b) => Number(a.excused !== null) - Number(b.excused !== null));
  return (
    <>
      {error && <div className="alert alert-danger" style={{ marginBottom: 12 }}>{error}</div>}
      {paused.map((d) => (
        <div key={d.nurse_id} className="alert alert-warning row-between" style={{ marginBottom: 8 }}>
          <span><b>{d.nurses!.full_name}</b>{" "}{t("موقوف عن الطلبات الجديدة {x}. زياراته المؤكدة زي ما هي.", { x: d.nurses!.paused_hold ? t("لحد ما تكلمه وتقرر") : t("لحد {paused_until}", { paused_until: whenText(d.nurses!.paused_until) }) })}</span>
          <span className="row" style={{ flexWrap: "nowrap" }}><a className="btn btn-sm" href={`tel:${d.nurses!.phone}`}>{t("كلمه")}</a>
            <button className="btn btn-sm" disabled={!!busy} onClick={() => run(d.nurse_id, "lift_pause", { p_nurse: d.nurse_id })}>{t("ارفع الإيقاف")}</button></span>
        </div>
      ))}
      <div className="a-rows">
        {rows === null && !error && <div className="card empty">{t("بيحمّل...")}</div>}
        {rows?.length === 0 && <div className="card empty">{t("محدش رجع في شيفت لحد دلوقتي ✓")}</div>}
        {list.map((d) => (
          <div key={d.id} className="a-row" style={{ cursor: "default" }}>
            <span><b>{d.nurses?.full_name}</b><small>{d.kind === "replaced" && d.was_moving ? t("اتبدّل") : all(KIND)[d.kind]} {notice(d)}{d.was_moving ? t(" وهو في الطريق") : d.was_confirmed ? t("، وكان مأكد") : ""}</small></span>
            <span><small>{d.visits ? <Link href={`/admin/requests?r=${d.visits.request_id}`}>#{d.visits.requests?.code} · {d.visits.requests?.patients?.full_name}</Link> : null} · {whenText(d.starts_at)}</small>
              <small>{[d.reason && all(REASON)[d.reason], d.note].filter(Boolean).join(t("، ")) || t("من غير سبب مكتوب")}</small></span>
            <span className="a-row-end">
              {d.excused === null ? <span className="row" style={{ flexWrap: "nowrap" }}>
                <button className="btn btn-sm" disabled={!!busy} onClick={() => run(d.id, "decide_dropout", { p_id: d.id, p_excused: true })}>{t("بعذر")}</button>
                <button className="btn btn-sm btn-danger" disabled={!!busy} onClick={() => confirm(t("{full_name}: من غير عذر؟ السياسة هتتطبق وهيوصله رسالة بيها.{x}", { full_name: d.nurses?.full_name, x: d.nurses?.penalty_terms_at ? "" : t(" من غير خصم فلوس، لأنه لسه ماوافقش على بند الخصم في العقد.") })) && run(d.id, "decide_dropout", { p_id: d.id, p_excused: false })}>{t("من غير عذر")}</button>
              </span> : d.excused ? <i className="chip">{t("بعذر")}</i> : <span className="row" style={{ justifyContent: "flex-end" }}>
                <i className="chip chip-danger">{t("{x} · ناقص {points_listed} {x2}{x3}", { x: d.occurrence === 1 ? t("أول مرة") : d.occurrence === 2 ? t("تاني مرة") : t("المرة رقم {occurrence}", { occurrence: d.occurrence }), points_listed: d.points_listed, x2: d.points_listed <= 10 ? t("نقط") : t("نقطة"), x3: Number(d.amount) > 0 ? t(" · خصم {amount}", { amount: money(d.amount) }) : "" })}</i>
                <button className="btn btn-sm btn-ghost" disabled={!!busy} onClick={() => confirm(t("تقبل العذر؟ النقط هترجع والخصم والإيقاف هيتلغوا.")) && run(d.id, "decide_dropout", { p_id: d.id, p_excused: true })}>{t("اقبل العذر")}</button></span>}
            </span>
          </div>
        ))}
      </div>
      <p className="muted small">{t("من غير عذر: بدري عن 12 ساعة ناقص 10 نقط، وأقل من كده ناقص 25 وإيقاف 3 أيام، وماراحش ناقص 50 ويقف لحد ما تكلمه. تاني مرة في 60 يوم أسبوع، وتالت مرة يقف لحد ما تنهي التعامل أو ترفع الإيقاف. الخصم 20% من مبلغ الشيفت، على اللي وافق على البند في العقد بس.")}</p>
    </>
  );
}
