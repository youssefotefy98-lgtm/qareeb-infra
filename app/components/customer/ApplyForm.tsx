"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { DISTRICTS } from "@/lib/districts";
import { HIRE_CATEGORIES, SKILLS } from "@/lib/hiring";
import { HIRE_SOURCES } from "@/lib/team";
import { useT } from "@/components/I18n";
import { numberFrom, typedProblem } from "@/lib/numbers";

type Zone = { id: number; name_ar: string };

/** Job application: a short form; who passes the automatic screen goes straight to picking an interview time */
export default function ApplyForm() {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const router = useRouter();
  const params = useSearchParams();
  const [zones, setZones] = useState<Zone[]>([]);
  const [f, setF] = useState({ name: "", phone: "", email: "", gender: "", category: "", hasLicense: false, hasSyndicate: false, hasCriminal: false,
    experience: "", skills: [] as string[], zones: [] as number[], district: "", days: "", heard: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const [already, setAlready] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));
  useEffect(() => { supabase.from("zones").select("id, name_ar").eq("active", true).order("id").then(({ data }: { data: Zone[] | null }) => setZones(data || [])); }, [supabase]);

  // the link they came from; without one, what they tell us
  const ref = params.get("ref"), src = ref ? `referral:${ref}` : params.get("src");
  const nurse = f.category === "technician" || f.category === "specialist";
  const ok = f.name.trim().length >= 3 && /^(\+?20|0)?1[0125][0-9]{8}$/.test(f.phone.replace(/\s/g, "")) && !!f.category && !!f.gender && f.zones.length > 0 && !typedProblem("experience", f.experience);

  async function submit() {
    setBusy(true); setError("");
    const { data, error } = await supabase.rpc("public_apply", {
      p_name: f.name, p_phone: f.phone, p_gender: f.gender, p_category: f.category, p_has_license: nurse ? f.hasLicense : null,
      p_has_syndicate: nurse ? f.hasSyndicate : null, p_experience: numberFrom(f.experience), p_skills: f.skills,
      p_zones: f.zones, p_district: f.district, p_days: f.days, p_email: f.email || null, p_source: src || f.heard || null,
      p_has_criminal: f.hasCriminal,
    });
    setBusy(false);
    if (error) { setError(errorText(error)); return; }
    const r = data as { token: string; stage: string; note?: string; existing?: boolean };
    if (r.existing) { setAlready(true); return; }   // the link goes to its owner only, never to whoever types the number
    if (["screening", "interview", "orientation", "documents", "accepted"].includes(r.stage)) router.push(`/join/${r.token}`);
    else setDone(r.note || "");
  }

  if (already) {
    return (
      <div className="m-card stack">
        <b>{t("إنت قدّمت معانا قبل كده 💚")}</b>
        <div className="small">{t("افتح اللينك اللي وصلك على واتساب لما قدّمت، هتلاقي فيه خطوتك الحالية. لو مش لاقيه، ابعتلنا على واتساب من نفس رقمك.")}</div>
      </div>
    );
  }

  if (done !== null) {
    return (
      <div className="m-card stack">
        <b>{t("شكراً إنك قدّمت معانا 💚")}</b>
        <div className="small">{t("للأسف التقديم مش مناسب دلوقتي{x}. بنحتفظ ببياناتك، ولو احتجنا في منطقتك هنكلمك. وتقدر تقدّم تاني بعد 90 يوم.", { x: done ? ` (${done})` : "" })}</div>
      </div>
    );
  }

  return (
    <div className="stack">
      {error && <div className="alert alert-danger">{error}</div>}
      <div className="m-card stack">
        <div className="field"><label>{t("اسمك بالكامل")}</label><input className="input" value={f.name} onChange={(e) => set("name", e.target.value)} autoComplete="name" /></div>
        <div className="grid-2">
          <div className="field"><label>{t("موبايل (واتساب)")}</label><input className="input ltr" style={{ display: "block" }} inputMode="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} placeholder="01xxxxxxxxx" /></div>
          <div className="field"><label>{t("النوع")}</label>
            <div className="grid-2">
              <button type="button" className={"btn" + (f.gender === "female" ? " btn-primary" : "")} onClick={() => set("gender", "female")}>{t("أنثى")}</button>
              <button type="button" className={"btn" + (f.gender === "male" ? " btn-primary" : "")} onClick={() => set("gender", "male")}>{t("ذكر")}</button>
            </div></div>
        </div>
        <div className="field"><label>{t("الإيميل (اختياري، بيوصلك عليه دعوة الإنترفيو)")}</label><input className="input ltr" style={{ display: "block" }} type="email" value={f.email} onChange={(e) => set("email", e.target.value)} /></div>
      </div>

      <div className="m-card stack">
        <div className="field"><label>{t("إنت إيه؟")}</label>
          <div className="stack" style={{ gap: 6 }}>
            {all(HIRE_CATEGORIES).map((c) => (
              <button key={c.key} type="button" className={"btn" + (f.category === c.key ? " btn-primary" : "")} style={{ justifyContent: "flex-start" }} onClick={() => set("category", c.key)}>{c.label}</button>
            ))}
          </div></div>
        {nurse && (
          <div className="stack" style={{ gap: 6 }}>
            <label className="check"><input type="checkbox" checked={f.hasLicense} onChange={(e) => set("hasLicense", e.target.checked)} />{" "}{t("معايا ترخيص مزاولة المهنة")}</label>
            <label className="check"><input type="checkbox" checked={f.hasSyndicate} onChange={(e) => set("hasSyndicate", e.target.checked)} />{" "}{t("معايا كارنيه النقابة")}</label>
          </div>
        )}
        <label className="check"><input type="checkbox" checked={f.hasCriminal} onChange={(e) => set("hasCriminal", e.target.checked)} />{" "}{t("معايا فيش وتشبيه حديث (أو أقدر أطلعه)")}</label>
        <div className="field"><label>{t("سنين الخبرة")}</label><input className="input" inputMode="numeric" aria-invalid={!!typedProblem("experience", f.experience)} value={f.experience} onChange={(e) => set("experience", e.target.value)} />
          {typedProblem("experience", f.experience) && <div className="small" role="alert" style={{ color: "var(--danger)" }}>{typedProblem("experience", f.experience)}</div>}</div>
        <div className="field"><label>{t("بتعرف تعمل إيه؟")}</label>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {SKILLS.map((s) => (
              <button key={s} type="button" className={"btn btn-sm" + (f.skills.includes(s) ? " btn-primary" : "")}
                onClick={() => set("skills", f.skills.includes(s) ? f.skills.filter((x) => x !== s) : [...f.skills, s])}>{t(s)}</button>
            ))}
          </div></div>
      </div>

      <div className="m-card stack">
        <div className="field"><label>{t("تقدر تشتغل فين؟")}</label>
          <div className="grid-3">
            {zones.map((z) => (
              <button key={z.id} type="button" className={"btn" + (f.zones.includes(z.id) ? " btn-primary" : "")}
                onClick={() => set("zones", f.zones.includes(z.id) ? f.zones.filter((x) => x !== z.id) : [...f.zones, z.id])}>{t(z.name_ar)}</button>
            ))}
          </div></div>
        <div className="field"><label>{t("ساكن فين؟ (الحي)")}</label>
          <input className="input" list="districts" value={f.district} onChange={(e) => set("district", e.target.value)} placeholder={t("مثلاً: شبرا، فيصل، مدينة نصر")} />
          <datalist id="districts">{DISTRICTS.map((d) => <option key={d} value={t(d)} />)}</datalist></div>
        <div className="field"><label>{t("الأيام والأوقات اللي تقدر تشتغلها")}</label>
          <input className="input" value={f.days} onChange={(e) => set("days", e.target.value)} placeholder={t("مثلاً: كل يوم بعد 4 العصر، والجمعة كلها")} /></div>
        {!src && (
          <div className="field"><label htmlFor="heard">{t("عرفت عننا منين؟ (اختياري)")}</label>
            <select id="heard" className="select" value={f.heard} onChange={(e) => set("heard", e.target.value)}>
              <option value="">{t("اختار")}</option>
              {HIRE_SOURCES.filter((s) => s.ask).map((s) => <option key={s.key} value={s.key}>{t(s.ask!)}</option>)}
            </select></div>
        )}
      </div>

      <button className="btn btn-primary m-btn-main" disabled={!ok || busy} onClick={submit}>{busy ? t("بيتبعت...") : t("قدّم")}</button>
      <div className="small muted" style={{ textAlign: "center" }}>{t("الشغل معانا بالقطعة (فريلانس): إنت بتحدد أيامك، وبتاخد مبلغك عن كل زيارة.")}</div>
    </div>
  );
}
