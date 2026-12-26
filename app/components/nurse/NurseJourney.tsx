"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "@/components/LangLink";
import { supabaseBrowser } from "@/lib/supabase/client";
import StepTrack from "@/components/StepTrack";
import InstallApp from "@/components/InstallApp";
import PushCard from "@/components/nurse/PushCard";
import LangSwitch from "@/components/LangSwitch";
import { useT } from "@/components/I18n";

type Me = { full_name: string; status: string; docs_status: string; docs_note: string | null; contract_accepted_at: string | null; criminal_waived_until: string | null };

/** Home of someone who is not activated yet: what is left before requests start. Once activated, the normal home shows. */
export default function NurseJourney({ children }: { children: ReactNode }) {
  const { t } = useT();
  const supabase = supabaseBrowser();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    const { data, error } = await supabase.from("nurses").select("full_name, status, docs_status, docs_note, contract_accepted_at, criminal_waived_until").eq("profile_id", user?.id).maybeSingle();
    if (!error) setMe(data as Me | null); else setMe((m) => m ?? null);
  }, [supabase]);
  const waiting = me?.status === "onboarding";
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(load, 30000);
    window.addEventListener("focus", load);
    return () => { clearInterval(id); window.removeEventListener("focus", load); };
  }, [waiting, load]);

  if (me === undefined) return <div className="m-body"><div className="m-card empty">{t("بيحمّل...")}</div></div>;
  if (!me || !waiting) return <>{children}</>;

  const sent = me.docs_status === "pending" || me.docs_status === "approved";
  const signed = !!me.contract_accepted_at;
  return (
    <>
      <header className="m-head">
        <LangSwitch className="lang-switch on-dark" />
        <div className="sub">{t("أهلاً {x}", { x: me.full_name.split(" ")[0] })}</div>
        <h1>{sent && signed ? t("كله تمام من ناحيتك") : t("فاضل خطوة وتبدأ")}</h1>
      </header>
      <div className="m-body">
        <div className="m-card">
          <StepTrack current={3}>
            <div className={"ob-task" + (sent ? " ok" : "")}>
              <div>
                <b>{t("ورقك والفيش")}</b>
                <div className="small muted">
                  {me.docs_status === "approved" ? t("اتقبل ✓") : me.docs_status === "pending" ? t("وصلنا وبنراجعه. هنبلغك على الواتساب.") :
                   me.docs_status === "rejected" ? t("محتاج تعديل: ") + (me.docs_note || t("افتح ورقك وشوف المطلوب")) : t("ارفعهم وابعتهم للمراجعة")}
                </div>
              </div>
              {me.docs_status !== "approved" && <Link href="/nurse/account#docs" className={"btn btn-sm" + (sent ? "" : " btn-primary")}>{sent ? t("شوف ورقك") : me.docs_status === "rejected" ? t("عدّل") : t("ارفع")}</Link>}
            </div>
            <div className={"ob-task" + (signed ? " ok" : "")}>
              <div><b>{t("عقد العمل الحر")}</b><div className="small muted">{signed ? t("وافقت عليه ✓") : t("اقراه ووافق عليه")}</div></div>
              {!signed && <Link href="/nurse/contract" className="btn btn-sm btn-primary">{t("افتح")}</Link>}
            </div>
            <div className="small muted">{t("أول ما الاتنين يخلصوا، حسابك بيتفعل لوحده وتوصلك رسالة.")}</div>
          </StepTrack>
        </div>
        <div className="m-card row-between">
          <div><b>{t("سجّل إتاحتك من دلوقتي")}</b><div className="small muted">{t("عشان الطلبات توصلك من أول يوم")}</div></div>
          <Link href="/nurse/availability" className="btn btn-sm">{t("إتاحتي")}</Link>
        </div>
        <InstallApp name={t("{brand} ممرض")} why={t("الطلبات الجديدة توصلك إشعار حتى لو الموبايل مقفول، وتفتح التطبيق بلمسة.")} />
        <PushCard />
      </div>
    </>
  );
}
