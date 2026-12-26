"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { EMPTY_HEALTH, FILE_TYPES, MAX_REPORTS, fromCase, healthReady, sendCaseFile, toCase, type CaseData, type Health, type Wishes } from "@/lib/case";
import { HealthFields, WishFields } from "./CaseFields";
import { BRAND } from "@/lib/site";

/** On the tracking page: finish or correct the patient's file, add reports, and send the ID when it is needed */
export default function CaseCard({ token, filesFailed }: { token: string; filesFailed: boolean }) {
  const supabase = supabaseBrowser();
  const [c, setC] = useState<CaseData | null>(null);
  const [edit, setEdit] = useState(false);
  const [tab, setTab] = useState<"case" | "wishes">("case");
  const [h, setH] = useState<Health>(EMPTY_HEALTH);
  const [w, setW] = useState<Wishes>({});
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(filesFailed ? { kind: "danger", text: "طلبك اتسجل، بس التقرير الطبي ماترفعش. ارفعه من هنا تاني." } : null);

  const load = useCallback(async () => {
    const { data } = await supabase.rpc("public_case", { p_token: token });
    if (data) setC(data as CaseData);
  }, [supabase, token]);
  useEffect(() => { load(); }, [load]);
  if (!c || !c.open) return null;

  const missing = !healthReady(fromCase(c), c.shift);
  const needId = c.id_wanted && c.id_state === "missing";
  const open = () => { setH(fromCase(c)); setW(c.wishes || {}); setTab("case"); setMsg(null); setEdit(true); };

  async function save() {
    setBusy("save"); setMsg(null);
    const { error } = await supabase.rpc("public_case_save", { p_token: token, p_data: toCase(h, w, c!.shift) });
    if (error) setMsg({ kind: "danger", text: errorText(error) });
    else { setEdit(false); setMsg({ kind: "success", text: "بيانات المريض اتحفظت ✓" }); await load(); }
    setBusy("");
  }
  async function send(kind: "report" | "id", file?: File) {
    if (!file) return;
    setBusy(kind); setMsg(null);
    const error = await sendCaseFile(token, kind, file, consent);
    setMsg(error ? { kind: "danger", text: error } : { kind: "success", text: kind === "id" ? "صورة البطاقة وصلت ✓" : "التقرير الطبي وصل ✓" });
    await load(); setBusy("");
  }

  return (
    <section className={"m-card stack" + (missing || needId ? " j-todo" : "")} aria-label="بيانات المريض">
      <div className="row-between">
        <div><b style={{ fontSize: 17 }}>{missing ? "كمّل بيانات المريض" : "بيانات المريض وصلت ✓"}</b>
          <div className="small muted">{missing ? "بتساعدنا نختار الممرض المناسب، ومش بتاخد دقيقة." : "تقدر تعدّلها لو حاجة اتغيرت."}</div></div>
        {!edit && <button type="button" className={"btn" + (missing ? " btn-primary" : " btn-sm")} onClick={open}>{missing ? "ابدأ" : "عدّل"}</button>}
      </div>
      {edit && <>
        <div className="seg" role="tablist" style={{ marginBottom: 0 }}>
          <button type="button" role="tab" aria-selected={tab === "case"} className={tab === "case" ? "on" : ""} onClick={() => setTab("case")}>حالة المريض</button>
          <button type="button" role="tab" aria-selected={tab === "wishes"} className={tab === "wishes" ? "on" : ""} onClick={() => setTab("wishes")}>مواصفات مقدم الخدمة</button>
        </div>
        {tab === "case" ? <HealthFields h={h} set={setH} shift={c.shift} /> : <WishFields w={w} set={setW} />}
        <div className="grid-2">
          <button type="button" className="btn" onClick={() => setEdit(false)}>إلغاء</button>
          <button type="button" className="btn btn-primary" disabled={!!busy || !healthReady(h, c.shift)} onClick={save}>{busy === "save" ? "بيحفظ..." : "احفظ"}</button>
        </div>
      </>}
      {c.shift && !edit && (
        <div className="case-part">
          <div><b>تقارير طبية عن الحالة</b><div className="small muted">{c.reports === 0 ? "لو عندك تقرير خروج أو روشتة، ارفعها هنا." : c.reports === 1 ? "وصلنا ملف واحد ✓" : `وصلنا ${c.reports} ملفات ✓`}</div></div>
          {c.reports < MAX_REPORTS && <label className="btn case-file" aria-disabled={!!busy}>{busy === "report" ? "بيرفع..." : "📎 ارفع تقرير"}
            <input type="file" accept={FILE_TYPES} disabled={!!busy} onChange={(e) => { send("report", e.target.files?.[0]); e.target.value = ""; }} /></label>}
        </div>
      )}
      {c.id_wanted && !edit && (
        <div className="case-part">
          <div><b>صورة بطاقة صاحب الطلب</b>
            <div className="small muted">{c.id_state === "checked" ? "اتراجعت ✓" : c.id_state === "sent" ? `وصلت ✓ وإدارة ${BRAND.ar} هتراجعها.` : `بنطلبها عشان نتأكد من هوية اللي بيحجز، ونحمي المريض ومقدم الخدمة. إدارة ${BRAND.ar} بس اللي بتشوفها. لو برّه مصر، ابعت الباسبور.`}</div></div>
          {c.id_state !== "checked" && <>
            <label className="check" style={{ alignItems: "flex-start" }}><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ marginTop: 4 }} />
              <span className="small">موافق إن {BRAND.ar} يحفظ صورة بطاقتي للتأكد من هويتي، حسب <a href="/privacy" target="_blank">سياسة الخصوصية</a>.</span></label>
            <label className={"btn case-file" + (consent && needId ? " btn-primary" : "")} aria-disabled={!consent || !!busy}>{busy === "id" ? "بيرفع..." : c.id_state === "sent" ? "ابعت صورة أوضح" : "📷 صوّر وش البطاقة"}
              <input type="file" accept={FILE_TYPES} disabled={!consent || !!busy} onChange={(e) => { send("id", e.target.files?.[0]); e.target.value = ""; }} /></label>
          </>}
        </div>
      )}
      {msg && <div className={"alert alert-" + msg.kind} role="status">{msg.text}</div>}
    </section>
  );
}
