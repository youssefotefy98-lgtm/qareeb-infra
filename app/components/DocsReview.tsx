"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { DOC_KINDS, DOCS_STATUS } from "@/components/nurse/NurseDocs";
import PaperCover from "@/components/PaperCover";
import { PAPERS } from "@/lib/providers";
import { useT } from "@/components/I18n";

type Doc = { id: string; kind: string; file_path: string; verified: boolean; shown_path: string | null; prepared_at: string | null; fix_note: string | null; url?: string };
type N = { id: string; full_name: string; docs_status: string; docs_note: string | null; license_number: string | null; license_expires_on: string | null; experience_years: number | null };

/** Management reviews a nurse's licence and ID. Approving unlocks requests for that nurse. */
export default function DocsReview({ nurseId, onClose, onDone }: { nurseId: string; onClose: () => void; onDone: () => void }) {
  const { t, all } = useT();
  const [cover, setCover] = useState<Doc | null>(null);
  const supabase = supabaseBrowser();
  const [n, setN] = useState<N | null>(null);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [note, setNote] = useState("");
  const [years, setYears] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
      const { data } = await supabase.from("nurses").select("id, full_name, docs_status, docs_note, license_number, license_expires_on, experience_years").eq("id", nurseId).single();
      setN(data as N); setNote((data as N)?.docs_note || ""); setYears(String((data as N)?.experience_years ?? ""));
      const { data: d } = await supabase.from("nurse_documents").select("id, kind, file_path, verified, shown_path, prepared_at, fix_note").eq("nurse_id", nurseId).order("uploaded_at");
      const list = (d as Doc[]) || [];
      if (list.length) {
        const { data: signed } = await supabase.storage.from("nurse-docs").createSignedUrls(list.map((x) => x.file_path), 600);
        list.forEach((x, i) => { x.url = signed?.[i]?.signedUrl; });
      }
      setDocs(list);
  }, [supabase, nurseId]);
  useEffect(() => { load(); }, [load]);

  async function review(approve: boolean) {
    setBusy(true); setError("");
    const { error } = await supabase.rpc("review_nurse_docs", { p_nurse: nurseId, p_approve: approve, p_note: note || null });
    setBusy(false);
    if (error) setError(errorText(error)); else { onDone(); onClose(); }
  }

  async function reviewExperience(ok: boolean) {
    setBusy(true); setError("");
    const { error } = await supabase.rpc("review_experience", { p_nurse: nurseId, p_ok: ok, p_years: ok && years !== "" ? Number(years) : null, p_note: note || null });
    setBusy(false);
    if (error) setError(errorText(error)); else { onDone(); onClose(); }
  }
  async function paper(d: Doc, action: "hide" | "reject") {
    setBusy(true); setError("");
    const { data: old, error } = await supabase.rpc("review_paper", { p_doc: d.id, p_action: action, p_note: action === "reject" ? note : null });
    if (old) await supabase.storage.from("nurse-shown").remove([old as string]);
    setBusy(false);
    if (error) setError(errorText(error)); else { if (action === "reject") setNote(""); await load(); onDone(); }
  }
  const proof = docs.filter((d) => d.kind in PAPERS);
  // with the first papers it is reviewed together with them
  const newExperience = n?.docs_status === "approved" && docs.some((d) => d.kind === "experience" && !d.verified);

  const expired = n?.license_expires_on && n.license_expires_on < new Date().toISOString().slice(0, 10);

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="card card-pad modal stack" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 720 }}>
        <div className="row-between">
          <h2>{t("ورق {full_name}", { full_name: n?.full_name })}</h2>
          {n && <span className={"chip " + DOCS_STATUS[n.docs_status]?.chip}>{t(DOCS_STATUS[n.docs_status]?.label.replace("ورقك", "الورق"))}</span>}
        </div>
        <dl className="kv">
          <dt>{t("رقم الترخيص")}</dt><dd className="ltr">{n?.license_number || "—"}</dd>
          <dt>{t("بينتهي")}</dt><dd>{n?.license_expires_on || "—"} {expired && <b style={{ color: "var(--danger)" }}>{t("منتهي")}</b>}</dd>
        </dl>
        {docs.length === 0 && <div className="alert alert-warning small">{t("مفيش ورق مرفوع. ممكن توافق لو شفت الورق الأصلي بنفسك.")}</div>}
        <div className="docs-grid">
          {DOC_KINDS.map((k) => docs.filter((d) => d.kind === k.key).map((d) => (
            <a key={d.id} href={d.url} target="_blank" rel="noreferrer" className="doc-tile">
              {d.file_path.endsWith(".pdf") ? <div className="doc-pdf">PDF</div> : d.url ? <img src={d.url} alt={k.label} /> : null}
              <span className="small">{k.label}</span>
            </a>
          )))}
        </div>
        {cover ? <PaperCover key={cover.id} doc={cover} label={all(PAPERS)[cover.kind as keyof typeof PAPERS]} onClose={() => setCover(null)} onDone={() => { setCover(null); load(); onDone(); }} /> : proof.length > 0 && (
          <div>
            <b>{t("الورق اللي العميل بيشوفه")}</b>
            <div className="small muted">{t("العميل بيفتح الورق ده من لينك المتابعة، بعد ما مقدم الخدمة يوافق على طلبه ولحد ما الخدمة تخلص. غطّي الرقم القومي والعنوان الأول.")}</div>
            {proof.map((d) => (
              <div key={d.id} className="paper-row">
                <span>{all(PAPERS)[d.kind as keyof typeof PAPERS]}{" "}<span className={"chip " + (d.fix_note ? "chip-danger" : d.shown_path ? "chip-success" : "chip-warning")}>{d.fix_note ? t("مستنيين صورة جديدة") : d.shown_path ? t("ظاهرة للعميل") : d.prepared_at ? t("مخفية") : t("محتاجة تتجهز")}</span></span>
                <span className="row">
                  <button type="button" className={"btn btn-sm" + (d.prepared_at ? "" : " btn-primary")} disabled={busy} onClick={() => setCover(d)}>{d.shown_path ? t("عدّل التغطية") : t("جهّزها واعرضها")}</button>
                  {(d.shown_path || !d.prepared_at) && <button type="button" className="btn btn-sm" disabled={busy} onClick={() => paper(d, "hide")}>{t("ماتعرضهاش")}</button>}
                  {n?.docs_status === "approved" && !d.shown_path && !d.fix_note && <button type="button" className="btn btn-sm" disabled={busy || !note.trim()} title={t("اكتب السبب في الملاحظة تحت")} onClick={() => paper(d, "reject")}>{t("اطلب صورة تانية")}</button>}
                </span>
              </div>
            ))}
          </div>
        )}
        {newExperience && (
          <div className="alert alert-info stack" style={{ gap: 8 }}>
            <b>{t("شهادة خبرة جديدة مستنية مراجعتك")}</b>
            <div className="small">{t("سنين الخبرة هتظهر للعملاء وهما بيختاروا، فاكتب اللي في الشهادة بالظبط.")}</div>
            <div className="row" style={{ alignItems: "flex-end" }}>
              <div className="field" style={{ width: 120 }}><label htmlFor="exp-years">{t("سنين الخبرة")}</label>
                <input id="exp-years" className="input" type="number" min={0} max={60} value={years} onChange={(e) => setYears(e.target.value)} /></div>
              <button className="btn btn-primary" disabled={busy || years === ""} onClick={() => reviewExperience(true)}>{t("الشهادة تمام ✓")}</button>
              <button className="btn" disabled={busy || !note.trim()} onClick={() => reviewExperience(false)}>{t("ارفض الشهادة")}</button>
            </div>
            <div className="small muted">{t("للرفض اكتب السبب في الملاحظة تحت.")}</div>
          </div>
        )}
        {!docs.some((d) => d.kind === "criminal_record") && (
          <div className="alert alert-warning small row-between" style={{ gap: 8 }}>
            <span>{t("الفيش والتشبيه مش مرفوع.")}</span>
            <button className="btn btn-sm" disabled={busy} onClick={async () => {
              setBusy(true); setError("");
              const { error } = await supabase.rpc("waive_criminal_record", { p_nurse: nurseId, p_days: 30 });
              setBusy(false);
              if (error) setError(errorText(error)); else setError(t("✓ يقدر يشتغل من غير الفيش 30 يوم. وافق على باقي الورق لو تمام."));
            }}>{t("يشتغل مؤقتاً من غير فيش (30 يوم)")}</button>
          </div>
        )}
        <div className="small muted">{t("اتأكد إن الاسم في الكارنيه زي البطاقة، والترخيص ساري، والصورة واضحة.")}</div>
        <div className="field"><label>{t("ملاحظة للممرض (مطلوبة لو هترفض)")}</label>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("مثلاً: صورة الكارنيه مش واضحة، صوّرها تاني")} /></div>
        {error && <div className="alert alert-danger small">{error}</div>}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button className="btn btn-ghost" onClick={onClose}>{t("إغلاق")}</button>
          <button className="btn btn-danger" disabled={busy} onClick={() => review(false)}>{t("ارفض واطلب تعديل")}</button>
          <button className="btn btn-primary" disabled={busy} onClick={() => review(true)}>{t("الورق تمام ✓")}</button>
        </div>
      </div>
    </div>
  );
}
