"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { PAPERS } from "@/lib/providers";
import { cairoToday } from "@/lib/availability";
import { useT } from "@/components/I18n";

type Doc = { id: string; kind: string; file_path: string; uploaded_at: string; verified: boolean; fix_note: string | null };
type Me = { id: string; category: string; criminal_waived_until: string | null; docs_status: string; docs_note: string | null; license_number: string | null; license_expires_on: string | null; experience_years: number | null };

// `nurseOnly`: not asked from nursing aides, who have no syndicate card or practice license. `aideOptional`: they may add it
export const DOC_KINDS: { key: string; label: string; required: boolean; nurseOnly?: boolean; aideOptional?: boolean }[] = [
  { key: "syndicate_card", label: "كارنيه النقابة", required: true, nurseOnly: true },
  { key: "national_id", label: "البطاقة (الوش والضهر)", required: true },
  { key: "license", label: "ترخيص مزاولة المهنة", required: true, nurseOnly: true },
  { key: "qualification", label: "المؤهل الدراسي", required: true, aideOptional: true },
  { key: "criminal_record", label: "الفيش والتشبيه", required: true },
  { key: "experience", label: "شهادة الخبرة", required: false },
  { key: "photo", label: "صورة شخصية", required: false },
];
export const DOCS_STATUS: Record<string, { label: string; chip: string }> = {
  missing: { label: "ورقك لسه مترفعش", chip: "chip-warning" },
  pending: { label: "ورقك بيتراجع", chip: "chip-brand" },
  approved: { label: "ورقك اتراجع ✓", chip: "chip-success" },
  rejected: { label: "محتاج تعدّل ورقك", chip: "chip-danger" },
};

/** Paperwork section for the nurse's account page. `compact` = banner for the home screen. */
export default function NurseDocs({ compact = false }: { compact?: boolean }) {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [me, setMe] = useState<Me | null>(null);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [lic, setLic] = useState("");
  const [exp, setExp] = useState("");
  const [years, setYears] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    const { data: n } = await supabase.from("nurses").select("id, category, criminal_waived_until, docs_status, docs_note, license_number, license_expires_on, experience_years").eq("profile_id", user?.id).single();
    setMe(n as Me | null);
    if (n) {
      setLic((n as Me).license_number || "");
      setExp((n as Me).license_expires_on || "");
      setYears(String((n as Me).experience_years ?? ""));
      const { data } = await supabase.from("nurse_documents").select("id, kind, file_path, uploaded_at, verified, fix_note").eq("nurse_id", (n as Me).id).order("uploaded_at");
      setDocs((data as Doc[]) || []);
    }
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  if (!me) return null;
  const has = (k: string) => docs.some((d) => d.kind === k);
  const aide = me.category === "aide";
  // the photos families see: still asked for after the approval when one is missing or has to be taken again
  const wanted = (k: string) => k in PAPERS && !docs.some((d) => d.kind === k && !d.fix_note);
  const st = all(DOCS_STATUS)[me.docs_status] || DOCS_STATUS.missing;

  // same rule as my_license_due(): the last 30 days, or already over
  const renewing = me.docs_status === "approved" && !!me.license_expires_on && new Date(me.license_expires_on).getTime() <= Date.now() + 30 * 86400000;

  if (compact) {
    if (me.docs_status === "approved") {
      if (renewing && me.license_expires_on! < cairoToday()) return null;       // WhyHidden says it, with the date
      if (renewing) return (
        <a href="/nurse/account#docs" className="alert alert-danger" style={{ display: "block", color: "inherit" }}>
          <b>{t("ترخيصك بينتهي {license_expires_on}", { license_expires_on: me.license_expires_on })}</b><div className="small">{t("ارفع الترخيص الجديد. من غيره الطلبات الجديدة بتقف.")}</div>
        </a>
      );
      const ask = aide ? docs.filter((d) => d.fix_note).map((d) => all(DOC_KINDS).find((k) => k.key === d.kind)?.label) : all(DOC_KINDS).filter((k) => wanted(k.key)).map((k) => k.label);
      if (ask.length) return (
        <a href="/nurse/account#docs" className="alert alert-warning" style={{ display: "block", color: "inherit" }}>
          <b>{t("ارفع: {x}", { x: ask.join(t("، ")) })}</b><div className="small">{t("العملاء بيشوفوا الورق اللي بيثبت ترخيصك، وده بيزوّد ثقتهم فيك.")}</div>
        </a>
      );
      if (!me.criminal_waived_until || docs.some((d) => d.kind === "criminal_record")) return null;
      return (
        <a href="/nurse/account#docs" className="alert alert-warning" style={{ display: "block", color: "inherit" }}>
          <b>{t("ارفع الفيش قبل {criminal_waived_until}", { criminal_waived_until: me.criminal_waived_until })}</b><div className="small">{t("بعد التاريخ ده الطلبات الجديدة بتقف لحد ما ترفعه.")}</div>
        </a>
      );
    }
    return (
      <a href="/nurse/account#docs" className={"alert " + (me.docs_status === "rejected" ? "alert-danger" : me.docs_status === "pending" ? "alert-info" : "alert-warning")} style={{ display: "block", color: "inherit" }}>
        <b>{st.label}</b>
        <div className="small">
          {me.docs_status === "pending" ? t("الإدارة بتراجع ورقك، وأول ما يتقبل هتبدأ توصلك طلبات.") :
           me.docs_status === "rejected" ? (me.docs_note || t("افتح حسابي وشوف المطلوب.")) :
           t("مش هتوصلك طلبات قبل ما ترفع ورقك والفيش. اضغط هنا.")}
        </div>
      </a>
    );
  }

  const locked = me.docs_status === "approved";
  const today = new Date().toISOString().slice(0, 10);
  const kinds = all(DOC_KINDS).filter((k) => !(aide && k.nurseOnly)).map((k) => (aide && k.aideOptional ? { ...k, required: false } : k));
  const waived = !!me.criminal_waived_until && me.criminal_waived_until >= today;
  // what still blocks sending, said in words instead of a greyed-out button
  const missing = [
    ...kinds.filter((k) => k.required && !has(k.key) && !(k.key === "criminal_record" && waived)).map((k) => k.label),
    ...(!aide && !lic.trim() ? [t("رقم الترخيص")] : []),
  ];

  async function upload(kind: string, files: FileList | null) {
    if (!files?.length || !me) return;
    setBusy(kind); setMsg(null);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      for (const f of Array.from(files).slice(0, 2)) {
        if (f.size > 8 * 1024 * 1024) throw new Error(t("الصورة أكبر من 8 ميجا"));
        const ext = (f.name.split(".").pop() || "jpg").toLowerCase();
        const path = `${user?.id}/${kind}-${Date.now()}-${Math.round(Math.random() * 1e4)}.${ext}`;
        const up = await supabase.storage.from("nurse-docs").upload(path, f, { contentType: f.type || "image/jpeg" });
        if (up.error) throw up.error;
        const ins = await supabase.from("nurse_documents").insert({ nurse_id: me.id, kind, file_path: path });
        if (ins.error) throw ins.error;
      }
      await load();
    } catch (e) { setMsg({ kind: "danger", text: errorText(e) }); }
    setBusy(null);
  }

  async function remove(d: Doc) {
    setBusy(d.id);
    await supabase.storage.from("nurse-docs").remove([d.file_path]);
    await supabase.from("nurse_documents").delete().eq("id", d.id);
    await load(); setBusy(null);
  }

  async function saveYears() {
    if (years === "" || Number(years) === me?.experience_years) return;
    const { error } = await supabase.rpc("set_my_experience", { p_years: Number(years) });
    if (error) setMsg({ kind: "danger", text: errorText(error) }); else load();
  }

  async function submit() {
    setBusy("submit"); setMsg(null);
    const { error } = await supabase.rpc("submit_my_docs", { p_license_number: lic, p_license_expires_on: exp || null });
    setBusy(null);
    if (error) setMsg({ kind: "danger", text: errorText(error) });
    else { setMsg({ kind: "success", text: t("اتبعت للمراجعة. هنبلغك أول ما يتقبل.") }); load(); }
  }

  return (
    <div className="m-card stack" id="docs">
      <div className="row-between"><b>{t("ورقي")}</b><span className={"chip " + st.chip}>{st.label}</span></div>
      {me.docs_status === "rejected" && me.docs_note && <div className="alert alert-danger small">{t("ملاحظة الإدارة: {docs_note}", { docs_note: me.docs_note })}</div>}
      {msg && <div className={"alert alert-" + msg.kind + " small"}>{msg.text}</div>}
      {kinds.map((k) => (
        <div key={k.key} id={k.key} className="row-between" style={{ borderBottom: "1px solid var(--border)", paddingBottom: 8 }}>
          <div>
            <div>{k.label} {k.required && <span className="small" style={{ color: "var(--danger)" }}>*</span>}</div>
            {k.key === "experience" && !has(k.key) && <div className="small muted">{t("من مستشفى أو مركز اشتغلت فيه. بعد المراجعة، سنين خبرتك بتظهر للعميل وهو بيختار.")}</div>}
            {docs.filter((d) => d.kind === k.key).map((d) => (
              <div key={d.id} className="small muted">
                ✓ {k.key === "experience" ? (d.verified ? t("اتراجعت") : t("اترفعت، والإدارة هتراجعها")) : d.fix_note ? <b style={{ color: "var(--danger)" }}>{t("محتاجة صورة تانية: {x}", { x: d.fix_note })}</b> : t("اترفعت")} {(!locked || ((k.key === "experience" || d.fix_note) && !d.verified)) && <button className="btn btn-ghost btn-sm" disabled={busy === d.id} onClick={() => remove(d)}>{t("امسح")}</button>}
              </div>
            ))}
          </div>
          {(!locked || (k.key === "criminal_record" && !has(k.key)) || (renewing && k.key === "license") || wanted(k.key) || (k.key === "experience" && !docs.some((d) => d.kind === k.key && d.verified))) && (
            <label className={"btn btn-sm" + (has(k.key) ? "" : " btn-primary")} style={{ cursor: "pointer" }}>
              {busy === k.key ? t("بيرفع...") : has(k.key) ? t("ضيف") : t("ارفع")}
              <input type="file" accept={k.key in PAPERS ? "image/*" : "image/*,application/pdf"} multiple hidden onChange={(e) => upload(k.key, e.target.files)} />
            </label>
          )}
        </div>
      ))}
      {me.criminal_waived_until && me.criminal_waived_until >= today && !has("criminal_record") && (
        <div className="alert alert-warning small">{t("الإدارة أجّلت الفيش لحد {criminal_waived_until}. ارفعه أول ما يطلع.", { criminal_waived_until: me.criminal_waived_until })}</div>
      )}
      {has("experience") && !docs.some((d) => d.kind === "experience" && d.verified) && (
        <div className="field"><label htmlFor="years">{t("سنين الخبرة اللي في الشهادة")}</label>
          <input id="years" className="input" type="number" inputMode="numeric" min={0} max={60} value={years} onChange={(e) => setYears(e.target.value)} onBlur={saveYears} /></div>
      )}
      {!aide && <div className="grid-2">
        <div className="field"><label>{t("رقم ترخيص المزاولة")}</label>
          <input className="input ltr" style={{ display: "block" }} value={lic} disabled={locked && !renewing} onChange={(e) => setLic(e.target.value)} /></div>
        <div className="field"><label>{t("بينتهي في")}</label>
          <input className="input" type="date" value={exp} disabled={locked && !renewing} onChange={(e) => setExp(e.target.value)} /></div>
      </div>}
      {!locked && (
        <button className="btn btn-primary m-btn-main" disabled={busy === "submit" || missing.length > 0} onClick={submit}>
          {me.docs_status === "pending" ? t("ابعت التعديل للمراجعة") : t("ابعت ورقي للمراجعة")}
        </button>
      )}
      {renewing && (
        <>
          <div className="alert alert-warning small">{t("ارفع صورة الترخيص الجديد واكتب تاريخه، وبعدين ابعته. الطلبات الجديدة بتستنى لحد ما الإدارة تراجعه.")}</div>
          <button className="btn btn-primary m-btn-main" disabled={busy === "submit" || !lic.trim() || !exp || exp <= me.license_expires_on!} onClick={submit}>{t("ابعت التجديد للمراجعة")}</button>
        </>
      )}
      {!locked && missing.length > 0 && <div className="small muted">{t("ناقص: {x}", { x: missing.join(t("، ")) })}</div>}
      <div className="small muted">{t("البطاقة والفيش الإدارة بس اللي بتشوفهم. الترخيص والكارنيه والمؤهل بيظهروا للعميل اللي وافقت على طلبه، بعد ما الإدارة تغطي الرقم القومي والعنوان.")}</div>
    </div>
  );
}
