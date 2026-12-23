"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { dateTime, errorText, money } from "@/lib/format";
import VisitReport from "@/components/nurse/VisitReport";
import EmergencyButton from "@/components/nurse/EmergencyButton";
import CashCollect from "@/components/nurse/CashCollect";

type Visit = {
  visit_id: string; status: string; request_code: number; service: string; service_kind: string;
  starts_at: string; ends_at: string; patient_name: string; age: number | null; gender: string | null;
  diagnosis: string | null; allergies: string | null; address: string; lat: number | null; lng: number | null;
  zone: string | null; amount: number; note: string | null; late_minutes: number | null;
  customer_left: number; cash_collected: number; session_no: number | null; sessions: number;
};

const NEXT: Record<string, { step: string; label: string; needsLocation: boolean } | undefined> = {
  scheduled: { step: "on_the_way", label: "اتحركت 🚗", needsLocation: true },
  confirmed: { step: "on_the_way", label: "اتحركت 🚗", needsLocation: true },
  on_the_way: { step: "arrived", label: "وصلت 📍", needsLocation: true },
  arrived: { step: "started", label: "بدأت الزيارة", needsLocation: false },
  started: { step: "complete", label: "اكتب التقرير وقفّل الزيارة", needsLocation: false },
  handed_over: { step: "complete", label: "خلصت الزيارة ✓", needsLocation: false },
};
const STATUS_TEXT: Record<string, string> = {
  scheduled: "مؤكدة", confirmed: "مؤكدة", on_the_way: "في الطريق", arrived: "وصلت", started: "شغال دلوقتي",
  handed_over: "اتسلّمت", completed: "خلصت",
};
const ORDER = ["confirmed", "on_the_way", "arrived", "started", "completed"];

function getLocation(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("الموبايل مش بيدعم تحديد المكان"));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      (e) => reject(new Error(e.code === 1 ? "اسمح لقريب يعرف مكانك من إعدادات المتصفح عشان نسجل الخطوة" : "مش قادرين نحدد مكانك، جرّب تاني في مكان مفتوح")),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 },
    );
  });
}

function arabicError(e: unknown) {
  const m = (e as { message?: string })?.message || "";
  const far = m.match(/على بعد (\d+) متر/);
  if (far) return { text: `انت على بعد ${far[1]} متر من العنوان. لو انت فعلاً عند الباب، صوّر الباب وإحنا هنسجل وصولك.`, far: true };
  if (/صورة الباب/.test(m)) return { text: m, far: true };
  return { text: errorText(e), far: false };
}

export default function NurseVisits() {
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Visit[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ id: string; kind: "danger" | "success"; text: string; far?: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const photoFor = useRef<Visit | null>(null);
  const [reportFor, setReportFor] = useState<Visit | null>(null);
  const [adminPhone, setAdminPhone] = useState<string | null>(null);
  useEffect(() => { supabase.rpc("public_contact").then(({ data }: { data: { whatsapp: string | null } | null }) => setAdminPhone(data?.whatsapp || null)); }, [supabase]);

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
    const next = NEXT[v.status];
    if (!next) return;
    if (next.step === "complete") { setReportFor(v); return; }
    setBusy(v.visit_id); setMsg(null);
    try {
      if (next.step === "complete") {
        const { error } = await supabase.rpc("complete_visit", { p_visit: v.visit_id });
        if (error) throw error;
        setMsg({ id: v.visit_id, kind: "success", text: "شكراً! الزيارة اتسجلت ومبلغك اتضاف لمستحقاتك." });
      } else {
        let loc: { lat: number; lng: number } | null = null;
        if (next.needsLocation) {
          try { loc = await getLocation(); } catch (e) {
            if (!photoPath && next.step === "arrived") {
              setMsg({ id: v.visit_id, kind: "danger", text: errorText(e) + "، أو صوّر الباب وإحنا هنسجل وصولك.", far: true });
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
        setMsg({ id: v.visit_id, kind: "success", text: next.step === "on_the_way" ? "ربنا معاك، العميل عرف إنك في الطريق." : "اتسجلت ✓" });
      }
      load();
    } catch (e) {
      const a = arabicError(e);
      setMsg({ id: v.visit_id, kind: "danger", text: a.text, far: a.far });
    }
    setBusy(null);
  }

  async function uploadDoorPhoto(file: File) {
    const v = photoFor.current;
    if (!v) return;
    setBusy(v.visit_id); setMsg(null);
    const { data: { user } } = await supabase.auth.getUser();
    const path = `${user?.id}/${v.visit_id}-${Date.now()}.jpg`;
    const { error } = await supabase.storage.from("visit-photos").upload(path, file, { contentType: file.type || "image/jpeg", upsert: false });
    setBusy(null);
    if (error) { setMsg({ id: v.visit_id, kind: "danger", text: "الصورة مارفعتش: " + errorText(error) }); return; }
    await doStep(v, path);
  }

  const active = rows.filter((v) => v.status !== "completed");
  const done = rows.filter((v) => v.status === "completed");

  return (
    <>
      <header className="m-head"><h1>زياراتي</h1><div className="sub">العنوان وبيانات المريض بتظهر هنا بعد تأكيد الإدارة</div></header>
      {reportFor && (
        <VisitReport visitId={reportFor.visit_id} isShift={reportFor.service_kind !== "quick"}
          onCancel={() => setReportFor(null)}
          onDone={() => { setMsg({ id: reportFor.visit_id, kind: "success", text: "شكراً! التقرير اتحفظ والزيارة اتقفلت." }); setReportFor(null); load(); }} />
      )}
      <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadDoorPhoto(f); e.target.value = ""; }} />
      <div className="m-body">
        {loading && <div className="m-card empty">بيحمّل...</div>}
        {!loading && active.length === 0 && <div className="m-card empty">مفيش زيارات مؤكدة دلوقتي.</div>}
        {active.map((v) => {
          const next = NEXT[v.status];
          const step = ORDER.indexOf(v.status === "scheduled" ? "confirmed" : v.status);
          const maps = v.lat && v.lng ? `https://www.google.com/maps/dir/?api=1&destination=${v.lat},${v.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v.address)}`;
          return (
            <div key={v.visit_id} className="m-card">
              <div className="row-between">
                <b>{v.service}{Number(v.sessions) > 1 && v.session_no ? <span className="small muted"> · جلسة {v.session_no} من {v.sessions}</span> : null}</b>
                <span className="chip chip-brand">{STATUS_TEXT[v.status] || v.status}</span>
              </div>
              <div className="steps" aria-hidden style={{ marginTop: 8 }}>{ORDER.slice(0, 4).map((s, i) => <span key={s} className={i <= step ? "on" : ""} />)}</div>
              <dl className="kv" style={{ marginTop: 10 }}>
                <dt>الميعاد</dt><dd>{dateTime(v.starts_at)}</dd>
                <dt>المريض</dt><dd>{v.patient_name}{v.age ? `، ${v.age} سنة` : ""}</dd>
                {v.diagnosis && <><dt>التشخيص</dt><dd>{v.diagnosis}</dd></>}
                {v.allergies && <><dt>حساسية</dt><dd style={{ color: "var(--danger)", fontWeight: 700 }}>⚠️ {v.allergies}</dd></>}
                <dt>العنوان</dt><dd>{v.address}{v.zone ? ` · ${v.zone}` : ""}</dd>
                {v.note && <><dt>ملاحظة</dt><dd>{v.note}</dd></>}
                <dt>مبلغك</dt><dd><b>{money(v.amount)}</b></dd>
              </dl>
              <a className="btn btn-block" style={{ marginTop: 10 }} href={maps} target="_blank" rel="noreferrer">افتح الطريق على الخريطة</a>
              {msg?.id === v.visit_id && <div className={"alert alert-" + msg.kind} style={{ marginTop: 10 }}>{msg.text}</div>}
              {msg?.id === v.visit_id && msg.far && (
                <button className="btn btn-block" style={{ marginTop: 8 }} disabled={busy === v.visit_id}
                  onClick={() => { photoFor.current = v; fileRef.current?.click(); }}>📷 صوّر الباب وسجّل الوصول</button>
              )}
              {["arrived", "started", "handed_over"].includes(v.status) && (
                <CashCollect visitId={v.visit_id} left={Number(v.customer_left || 0)} collected={Number(v.cash_collected || 0)} onDone={load} />
              )}
              {next && (
                <button className="btn btn-primary m-btn-main" disabled={busy === v.visit_id} onClick={() => doStep(v)}>
                  {busy === v.visit_id ? "..." : next.label}
                </button>
              )}
              {["on_the_way", "arrived", "started"].includes(v.status) && <EmergencyButton visitId={v.visit_id} adminPhone={adminPhone} />}
            </div>
          );
        })}
        {done.length > 0 && (
          <>
            <h2 className="m-title">خلصت الأسبوع ده</h2>
            {done.map((v) => (
              <div key={v.visit_id} className="m-card row-between">
                <div><b>{v.service}</b><div className="small muted">{dateTime(v.starts_at)} · {v.patient_name}</div></div>
                <b>{money(v.amount)}</b>
              </div>
            ))}
          </>
        )}
      </div>
    </>
  );
}
