"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { CONTRACT, CONTRACT_VERSION } from "@/lib/contract";
import { useT } from "@/components/I18n";
import { localeOf, pageLang } from "@/lib/i18n";

/** The freelance agreement, read and accepted in the app */
export default function ContractView() {
  const { t, all } = useT();
  const supabase = supabaseBrowser();
  const router = useRouter();
  const [accepted, setAccepted] = useState<string | null | undefined>(undefined);
  const [check, setCheck] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    supabase.from("nurses").select("contract_accepted_at").maybeSingle()
      .then(({ data }: { data: { contract_accepted_at: string | null } | null }) => setAccepted(data?.contract_accepted_at ?? null));
  }, [supabase]);
  async function accept() {
    const { error } = await supabase.rpc("accept_contract");
    if (error) setErr(errorText(error)); else router.push("/nurse");
  }
  return (
    <>
      <header className="m-head"><h1>{t("عقد العمل الحر")}</h1><div className="sub">{t("نسخة {CONTRACT_VERSION}", { CONTRACT_VERSION })}</div></header>
      <div className="m-body">
        <div className="m-card contract">
          {all(CONTRACT).map((s) => (<div key={s.h}><b>{s.h}</b>{s.p.map((x) => <p key={x}>{x}</p>)}</div>))}
        </div>
        {accepted ? (
          <div className="alert alert-success">{t("وافقت على العقد يوم {x} ✓", { x: new Date(accepted).toLocaleDateString(localeOf(pageLang())) })}</div>
        ) : accepted === null && (
          <div className="m-card stack">
            <label className="check"><input type="checkbox" checked={check} onChange={(e) => setCheck(e.target.checked)} />{" "}{t("قريت العقد وموافق على كل بنوده")}</label>
            <button className="btn btn-primary" disabled={!check} onClick={accept}>{t("أوافق")}</button>
            {err && <div className="alert alert-danger small">{err}</div>}
          </div>
        )}
      </div>
    </>
  );
}
