"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { dateTime, errorText, money } from "@/lib/format";
import ConfirmShifts from "@/components/nurse/ConfirmShifts";
import VisitReport from "@/components/nurse/VisitReport";
import VisitCard, { type Visit } from "@/components/nurse/VisitCard";
import { clock, dayText, workedText } from "@/lib/journey";
import { useT } from "@/components/I18n";
import { tr } from "@/lib/i18n";


export const NEXT: Record<string, { step: string; label: string; needsLocation: boolean } | undefined> = {
  scheduled: { step: "on_the_way", label: "اتحركت 🚗", needsLocation: true },
  confirmed: { step: "on_the_way", label: "اتحركت 🚗", needsLocation: true },
  on_the_way: { step: "arrived", label: "وصلت 📍", needsLocation: true },
  arrived: { step: "started", label: "بدأت الزيارة", needsLocation: false },
  started: { step: "complete", label: "اكتب التقرير وقفّل الزيارة", needsLocation: false },
  handed_over: { step: "complete", label: "خلصت الزيارة ✓", needsLocation: false },
};
const MOVING = ["on_the_way", "arrived", "started", "handed_over"];

function getLocation(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error(tr("الموبايل مش بيدعم تحديد المكان")));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      (e) => reject(new Error(e.code === 1 ? tr("اسمح ل{brand} يعرف مكانك من إعدادات المتصفح عشان نسجل الخطوة") : tr("مش قادرين نحدد مكانك، جرّب تاني في مكان مفتوح"))),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  });
}

function arabicError(e: unknown) {
  const m = (e as { message?: string })?.message || "";
  const far = m.match(/على بعد (\d+) متر/);
  if (far) return { text: tr("انت على بعد {x} متر من العنوان. لو انت فعلاً عند الباب، صوّر الباب وإحنا هنسجل وصولك.", { x: far[1] }), far: true };
  if (/صورة الباب/.test(m)) return { text: m, far: true };
  return { text: errorText(e), far: false };
}

export default function NurseVisits() {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Visit[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ id: string; kind: "danger" | "success"; text: string; far?: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const photoFor = useRef<Visit | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [female, setFemale] = useState(false);
  const [reportFor, setReportFor] = useState<Visit | null>(null);
  const [adminPhone, setAdminPhone] = useState<string | null>(null);
  useEffect(() => { supabase.rpc("public_contact").then(({ data }: { data: { whatsapp: string | null } | null }) => setAdminPhone(data?.whatsapp || null));
    supabase.rpc("my_summary").then(({ data }: { data: { gender: string | null }[] | null }) => setFemale(data?.[0]?.gender === "female")); }, [supabase]);

  const load = useCallback(async () => {
    const { data } = await supabase.rpc("my_visits", { p_include_recent: true });
    setRows((data as Visit[]) || []);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    load();
    const ch = supabase.channel("nurse-visits").on("postgres_changes", { event: "*", schema: "public", table: "visits" }, () => load()).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [supabase, load]);

  async function doStep(v: Visit, photoPath?: string) {
    const next = all(NEXT)[v.status];
    if (!next) return;
    if (next.step === "complete") { setReportFor(v); return; }
    setBusy(v.visit_id); setMsg(null);
    try {
      if (next.step === "complete") {
        const { error } = await supabase.rpc("complete_visit", { p_visit: v.visit_id });
        if (error) throw error;
        setMsg({ id: v.visit_id, kind: "success", text: t("شكراً! الزيارة اتسجلت ومبلغك اتضاف لمستحقاتك.") });
      } else {
        let loc: { lat: number; lng: number } | null = null;
        if (next.needsLocation) {
          try { loc = await getLocation(); } catch (e) {
            if (!photoPath && next.step === "arrived") {
              setMsg({ id: v.visit_id, kind: "danger", text: errorText(e) + t("، أو صوّر الباب وإحنا هنسجل وصولك."), far: true });
              setBusy(null);
              return;
            }
            if (!photoPath) throw e;
          }
        }
        const { error } = await supabase.rpc("nurse_step", {
          p_visit: v.visit_id, p_step: next.step, p_lat: loc?.lat ?? null, p_lng: loc?.lng ?? null, p_photo: photoPath ?? null,
        });
        if (error) throw error;
        setMsg({ id: v.visit_id, kind: "success", text: next.step === "on_the_way" ? t("ربنا معاك، العميل عرف إنك في الطريق.") : next.step === "arrived" ? t("اتسجل وصولك ✓") : t("بالتوفيق ✓") });
      }
      load();
    } catch (e) {
      const a = arabicError(e);
      setMsg({ id: v.visit_id, kind: "danger", text: a.text, far: a.far });
    }
    setBusy(null);
  }

  // back-to-back days of a package: the nurse never left
  async function carryOn(v: Visit) {
    setBusy(v.visit_id); setMsg(null);
    const { error } = await supabase.rpc("continue_shift", { p_visit: v.visit_id });
    setBusy(null);
    setMsg(error ? { id: v.visit_id, kind: "danger", text: errorText(error) } : { id: v.visit_id, kind: "success", text: t("الشيفت الجديد بدأ ✓") });
    load();
  }

  async function uploadDoorPhoto(file: File) {
    const v = photoFor.current;
    if (!v) return;
    setBusy(v.visit_id); setMsg(null);
    const { data: { user } } = await supabase.auth.getUser();
    const path = `${user?.id}/${v.visit_id}-${Date.now()}.jpg`;
    const { error } = await supabase.storage.from("visit-photos").upload(path, file, { contentType: file.type || "image/jpeg", upsert: false });
    setBusy(null);
    if (error) { setMsg({ id: v.visit_id, kind: "danger", text: t("الصورة مارفعتش: ") + errorText(error) }); return; }
    await doStep(v, path);
  }

  const active = rows.filter((v) => v.status !== "completed");
  const done = rows.filter((v) => v.status === "completed");
  // one visit at a time: the one under way, then the one picked, then the nearest
  const moving = active.find((v) => MOVING.includes(v.status));
  const focus = moving || active.find((v) => v.visit_id === picked) || active[0];
  const rest = active.filter((v) => v !== focus);

  return (
    <>
      <header className="m-head"><h1>{t("زياراتي")}</h1><div className="sub">{active.length ? t("خطوة بخطوة، والزرار الأخضر بيقولك تعمل إيه") : t("العنوان وبيانات المريض بيظهروا هنا بعد تأكيد الإدارة")}</div></header>
      {reportFor && (
        <VisitReport visitId={reportFor.visit_id} shift={reportFor.started_at && reportFor.due_at ? { start: reportFor.started_at, due: reportFor.due_at, early: reportFor.early_minutes } : null} isShift={reportFor.service_kind !== "quick"} female={female}
          onCancel={() => setReportFor(null)}
          onDone={() => { setMsg({ id: reportFor.visit_id, kind: "success", text: t("شكراً! التقرير اتحفظ، والزيارة اتقفلت ومبلغك اتسجل.") }); setReportFor(null); load(); }} />
      )}
      <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadDoorPhoto(f); e.target.value = ""; }} />
      <div className="m-body">
        {msg && msg.id !== focus?.visit_id && <div className={"alert alert-" + msg.kind}>{msg.text}</div>}
        <ConfirmShifts female={female} onChanged={load} />
        {loading && <div className="m-card empty">{t("بيحمّل...")}</div>}
        {!loading && active.length === 0 && <div className="m-card empty">{t("مفيش زيارات مؤكدة دلوقتي.")}</div>}
        {focus && (
          <VisitCard key={focus.visit_id} v={focus} female={female} busy={busy === focus.visit_id} msg={msg?.id === focus.visit_id ? msg : null} adminPhone={adminPhone}
            action={all(NEXT)[focus.status]?.label} onAction={() => doStep(focus)} onContinue={() => carryOn(focus)} onPhoto={() => { photoFor.current = focus; fileRef.current?.click(); }} reload={load} />
        )}
        {rest.length > 0 && <h2 className="m-title">{t("بعد كده")}</h2>}
        {rest.map((v) => (
          <button key={v.visit_id} type="button" className="m-card j-row row-between" disabled={!!moving} onClick={() => { setPicked(v.visit_id); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
            <span><b>{dayText(v.starts_at)} {clock(v.starts_at)}</b><br /><span className="small muted">{t(v.service)} · {v.patient_name}{t(v.district) ? ` · ${t(v.district)}` : ""}{Number(v.sessions) > 1 && v.session_no ? t(" · جلسة {session_no} من {sessions}", { session_no: v.session_no, sessions: v.sessions }) : ""}</span></span>
            {!moving && <span className="small" style={{ color: "var(--brand)", fontWeight: 700 }}>{t("افتح")}</span>}
          </button>
        ))}
        {done.length > 0 && (
          <>
            <h2 className="m-title">{t("خلصت الأسبوع ده")}</h2>
            {done.map((v) => (
              <div key={v.visit_id} className="m-card row-between">
                <div><b>{t(v.service)}</b><div className="small muted">{dateTime(v.starts_at)} · {v.patient_name}</div>{v.started_at && v.ended_at && <div className="small">{workedText(v.started_at, v.ended_at)}</div>}</div>
                <b>{money(v.amount)}</b>
              </div>
            ))}
          </>
        )}
      </div>
    </>
  );
}
