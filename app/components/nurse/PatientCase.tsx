"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { CONDITIONS, MOBILITY, labels } from "@/lib/case";
import { useT } from "@/components/I18n";

type File = { conditions: string[]; history: string | null; surgeries: boolean | null; surgeries_note: string | null; mobility: string | null; weight_kg: number | null; report_paths: string[] };

/** What the family wrote about the patient, for the nurse who holds the visit */
export default function PatientCase({ visitId }: { visitId: string }) {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [c, setC] = useState<File | null>(null);
  const [links, setLinks] = useState<string[]>([]);
  useEffect(() => {
    supabase.rpc("my_case", { p_visit: visitId }).then(async ({ data }: { data: File | null }) => {
      setC(data);
      if (!data?.report_paths.length) return;
      const { data: signed } = await supabase.storage.from("case-files").createSignedUrls(data.report_paths, 3600);
      setLinks(((signed || []) as { signedUrl: string }[]).map((x) => x.signedUrl).filter(Boolean));
    });
  }, [supabase, visitId]);
  if (!c) return null;
  const ill = labels(c.conditions, all(CONDITIONS));
  if (!ill.length && !c.history && c.surgeries === null && !c.mobility && !c.weight_kg && !links.length) return null;
  return (
    <section className="case-nurse" aria-label={t("ملف المريض")}>
      <b>{t("ملف المريض")}</b>
      <dl className="kv">
        {c.mobility && <><dt>{t("الحركة")}</dt><dd><b>{all(MOBILITY)[c.mobility]}</b></dd></>}
        {c.weight_kg && <><dt>{t("الوزن")}</dt><dd>{t("{weight_kg} كيلو", { weight_kg: c.weight_kg })}</dd></>}
        {ill.length > 0 && <><dt>{t("أمراض")}</dt><dd>{ill.join(t("، "))}</dd></>}
        {c.history && <><dt>{t("تفاصيل")}</dt><dd>{c.history}</dd></>}
        {c.surgeries !== null && <><dt>{t("عمليات##surgery")}</dt><dd>{c.surgeries ? c.surgeries_note || t("نعم") : t("لا")}</dd></>}
        {links.length > 0 && <><dt>{t("تقارير")}</dt><dd className="row">{links.map((u, i) => <a key={u + i} href={u} target="_blank" rel="noreferrer">{links.length > 1 ? t("تقرير {x}", { x: i + 1 }) : t("افتح التقرير")}</a>)}</dd></>}
      </dl>
    </section>
  );
}

/** On a new request, before accepting: can she handle this patient? */
export function OfferCase({ offerId }: { offerId: string }) {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const [c, setC] = useState<Pick<File, "conditions" | "mobility" | "weight_kg"> | null>(null);
  useEffect(() => { supabase.rpc("my_offer_case", { p_offer: offerId }).then(({ data }: { data: typeof c }) => setC(data)); }, [supabase, offerId]);
  const ill = labels(c?.conditions, all(CONDITIONS));
  if (!c) return null;
  return <>
    {c.mobility && <div className={c.weight_kg ? "" : "wide"}><span>{t("الحركة")}</span><b>{all(MOBILITY)[c.mobility]}</b></div>}
    {c.weight_kg && <div className={c.mobility ? "" : "wide"}><span>{t("الوزن")}</span><b>{t("{weight_kg} كيلو", { weight_kg: c.weight_kg })}</b></div>}
    {ill.length > 0 && <div className="wide"><span>{t("أمراض عنده")}</span><b>{ill.join(t("، "))}</b></div>}
  </>;
}
