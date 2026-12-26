"use client";

import { useId } from "react";
import { CONDITIONS, FILE_TYPES, GENDER_WISH, MAX_REPORTS, MOBILITY, TRAITS, type Health, type Wishes } from "@/lib/case";
import { useT } from "@/components/I18n";
import { typedProblem } from "@/lib/numbers";

const toggle = (list: string[], k: string) => (list.includes(k) ? list.filter((x) => x !== k) : [...list, k]);

function Chips({ from, on, pick }: { from: Record<string, string>; on: string[]; pick: (k: string) => void }) {
  const { t } = useT();
  return <div className="case-chips">{Object.entries(from).map(([k, v]) => <button key={k} type="button" aria-pressed={on.includes(k)} onClick={() => pick(k)}>{t(v)}</button>)}</div>;
}

/** Medical history and surgeries for everyone; mobility and weight for 12 and 24-hour shifts */
export function HealthFields({ h, set, shift }: { h: Health; set: (h: Health) => void; shift: boolean }) {
  const { t } = useT();
  const id = useId();
  const up = (x: Partial<Health>) => set({ ...h, ...x });
  return (
    <>
      <div className="field" role="group" aria-labelledby={id + "c"}><label id={id + "c"}>{t("التاريخ المرضي (اختار اللي عنده)")}</label>
        <Chips from={CONDITIONS} on={h.conditions} pick={(k) => up({ conditions: toggle(h.conditions, k) })} />
        <textarea className="textarea" aria-label={t("تفاصيل التاريخ المرضي")} maxLength={1000} value={h.history} onChange={(e) => up({ history: e.target.value })} placeholder={t("أمراض تانية، أو أدوية بياخدها بانتظام (اختياري)")} /></div>
      <div className="field" role="group" aria-labelledby={id + "s"}><label id={id + "s"}>{t("عمل أي عمليات جراحية قبل كده؟")}</label>
        <div className="grid-2">
          <button type="button" aria-pressed={h.surgeries === true} className={"btn" + (h.surgeries === true ? " btn-primary" : "")} onClick={() => up({ surgeries: true })}>{t("نعم")}</button>
          <button type="button" aria-pressed={h.surgeries === false} className={"btn" + (h.surgeries === false ? " btn-primary" : "")} onClick={() => up({ surgeries: false, surgeriesNote: "" })}>{t("لا")}</button>
        </div>
        {h.surgeries && <input className="input" aria-label={t("تفاصيل العمليات")} maxLength={500} value={h.surgeriesNote} onChange={(e) => up({ surgeriesNote: e.target.value })} placeholder={t("عملية إيه، وإمتى؟")} />}</div>
      {shift && <>
        <div className="field" role="group" aria-labelledby={id + "m"}><label id={id + "m"}>{t("طبيعة الحركة")}</label>
          <div className="grid-2">{Object.entries(MOBILITY).map(([k, v]) => <button key={k} type="button" aria-pressed={h.mobility === k} className={"btn" + (h.mobility === k ? " btn-primary" : "")} onClick={() => up({ mobility: k })}>{t(v)}</button>)}</div></div>
        <div className="field"><label htmlFor={id + "w"}>{t("الوزن التقريبي بالكيلو (اختياري)")}</label>
          <input id={id + "w"} className="input" inputMode="decimal" aria-invalid={!!typedProblem("weight", h.weight)} value={h.weight} onChange={(e) => up({ weight: e.target.value })} placeholder={t("مثلاً: 75")} />
          {typedProblem("weight", h.weight) && <div className="small" role="alert" style={{ color: "var(--danger)" }}>{typedProblem("weight", h.weight)}</div>}
          <div className="small muted">{t("الحركة والوزن بيعرّفونا لو المريض محتاج حد يقدر يشيله ويحركه.")}</div></div>
      </>}
    </>
  );
}

/** Kept in the form until the booking is sent, then uploaded with it */
export function ReportPicker({ files, set }: { files: File[]; set: (f: File[]) => void }) {
  const { t } = useT();
  return (
    <div className="field"><label>{t("تقارير طبية عن الحالة (اختياري)")}</label>
      {files.map((f, i) => <div key={i} className="row-between small"><span style={{ overflowWrap: "anywhere" }}>📄 <bdi>{f.name}</bdi></span><button type="button" className="btn btn-sm" onClick={() => set(files.filter((_, x) => x !== i))}>{t("شيل")}</button></div>)}
      {files.length < MAX_REPORTS && <label className="btn case-file">
        {t("📎 ارفع صورة أو ملف PDF")}
        <input type="file" accept={FILE_TYPES} multiple onChange={(e) => { set([...files, ...Array.from(e.target.files || [])].slice(0, MAX_REPORTS)); e.target.value = ""; }} />
      </label>}
      <div className="small muted">{t("زي تقرير خروج من المستشفى أو آخر روشتة. بيشوفها الممرض المكلف وإدارة {brand} بس.")}</div></div>
  );
}

/** What the family would like in the provider. Wishes, not a promise. */
export function WishFields({ w, set }: { w: Wishes; set: (w: Wishes) => void }) {
  const { t } = useT();
  const id = useId();
  return (
    <>
      <div className="field" role="group" aria-labelledby={id + "g"}><label id={id + "g"}>{t("تفضّل مين؟")}</label>
        <div className="grid-3">
          {Object.entries(GENDER_WISH).map(([k, v]) => <button key={k} type="button" aria-pressed={w.gender === k} className={"btn" + (w.gender === k ? " btn-primary" : "")} onClick={() => set({ ...w, gender: k as Wishes["gender"] })}>{t(v)}</button>)}
          <button type="button" aria-pressed={!w.gender} className={"btn" + (!w.gender ? " btn-primary" : "")} onClick={() => set({ ...w, gender: undefined })}>{t("مش فارقة")}</button>
        </div></div>
      <div className="field" role="group" aria-labelledby={id + "t"}><label id={id + "t"}>{t("مواصفات تهمك (اختياري)")}</label>
        <Chips from={TRAITS} on={w.traits || []} pick={(k) => set({ ...w, traits: toggle(w.traits || [], k) })} /></div>
      <div className="field"><label htmlFor={id + "n"}>{t("حاجة تانية تحبها في مقدم الخدمة؟ (اختياري)")}</label>
        <textarea id={id + "n"} className="textarea" maxLength={300} value={w.note || ""} onChange={(e) => set({ ...w, note: e.target.value })} placeholder={t("مثلاً: يكون اتعامل مع مريض زهايمر قبل كده")} /></div>
      <div className="small muted">{t("هنحاول نختار الأقرب للي طلبته حسب المتاح في ميعادك.")}</div>
    </>
  );
}
