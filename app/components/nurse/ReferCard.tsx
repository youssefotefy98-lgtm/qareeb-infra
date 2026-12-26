"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { STEPS, STEP_OF } from "@/lib/hiring";
import { SITE_URL } from "@/lib/site";
import { useT } from "@/components/I18n";
import { tr, inArabic } from "@/lib/i18n";

type Referrals = { code: number; people: { name: string; stage: string; applied: string; visits: number }[] };
const where = (p: Referrals["people"][number]) =>
  p.stage === "rejected" || p.stage === "applied" ? tr("ماكملش المرة دي") : p.stage === "accepted" ? (p.visits ? tr("اتفعل · {visits} زيارة", { visits: p.visits }) : tr("اتفعل ✓")) : tr("في خطوة {x}", { x: tr(STEPS[STEP_OF[p.stage]]?.title || "التقديم") });

/** A nurse invites colleagues with their own link and sees how far each one got */
export default function ReferCard() {
  const { t } = useT();
  const supabase = supabaseBrowser();
  const [d, setD] = useState<Referrals | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { supabase.rpc("my_referrals").then(({ data }: { data: Referrals | null }) => setD(data)); }, [supabase]);
  if (!d?.code) return null;
  const link = `${SITE_URL}/join?ref=${d.code}`;
  const text = inArabic("أنا بشتغل مع \"{brand}\" في التمريض المنزلي: بتختار أيامك ومناطقك، والمبلغ بيبان قبل ما توافق على الطلب. لو يناسبك قدّم من اللينك ده: {link}", { link });
  return (
    <div className="m-card stack">
      <div><b>{t("رشّح زميل شاطر")}</b><div className="small muted">{t("ابعتله لينكك، وتابع هو وصل لفين من هنا.")}</div></div>
      <div className="grid-2">
        <a className="btn btn-primary" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">{t("ابعته واتساب")}</a>
        <button className="btn" onClick={() => { navigator.clipboard.writeText(link); setCopied(true); }}>{copied ? t("اتنسخ ✓") : t("انسخ اللينك")}</button>
      </div>
      {d.people.map((p, i) => (
        <div key={i} className="row-between small" style={{ paddingTop: 8, borderTop: "1px solid var(--border)" }}><b>{p.name}</b><span className="muted">{where(p)}</span></div>
      ))}
    </div>
  );
}
