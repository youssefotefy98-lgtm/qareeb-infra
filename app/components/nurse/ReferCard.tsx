"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { STEPS, STEP_OF } from "@/lib/hiring";
import { BRAND, SITE_URL } from "@/lib/site";

type Referrals = { code: number; people: { name: string; stage: string; applied: string; visits: number }[] };
const where = (p: Referrals["people"][number]) =>
  p.stage === "rejected" || p.stage === "applied" ? "ماكملش المرة دي" : p.stage === "accepted" ? (p.visits ? `اتفعل · ${p.visits} زيارة` : "اتفعل ✓") : `في خطوة ${STEPS[STEP_OF[p.stage]]?.title || "التقديم"}`;

/** A nurse invites colleagues with their own link and sees how far each one got */
export default function ReferCard() {
  const supabase = supabaseBrowser();
  const [d, setD] = useState<Referrals | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { supabase.rpc("my_referrals").then(({ data }: { data: Referrals | null }) => setD(data)); }, [supabase]);
  if (!d?.code) return null;
  const link = `${SITE_URL}/join?ref=${d.code}`;
  const text = `أنا بشتغل مع "${BRAND.ar}" في التمريض المنزلي: بتختار أيامك ومناطقك، والمبلغ بيبان قبل ما توافق على الطلب. لو يناسبك قدّم من اللينك ده: ${link}`;
  return (
    <div className="m-card stack">
      <div><b>رشّح زميل شاطر</b><div className="small muted">ابعتله لينكك، وتابع هو وصل لفين من هنا.</div></div>
      <div className="grid-2">
        <a className="btn btn-primary" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">ابعته واتساب</a>
        <button className="btn" onClick={() => { navigator.clipboard.writeText(link); setCopied(true); }}>{copied ? "اتنسخ ✓" : "انسخ اللينك"}</button>
      </div>
      {d.people.map((p, i) => (
        <div key={i} className="row-between small" style={{ paddingTop: 8, borderTop: "1px solid var(--border)" }}><b>{p.name}</b><span className="muted">{where(p)}</span></div>
      ))}
    </div>
  );
}
