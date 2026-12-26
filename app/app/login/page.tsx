"use client";

import { Suspense, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import InstallApp from "@/components/InstallApp";
import { appOf } from "@/lib/install";
import { isPhone, phoneToEmail } from "@/lib/nurse-login";
import { isSplit, URLS } from "@/lib/hosts";
import LangSwitch from "@/components/LangSwitch";
import { useT } from "@/components/I18n";
import { LOGO } from "@/lib/site";

function LoginForm() {
  const { t, lang } = useT();
  const router = useRouter();
  const params = useSearchParams();
  const app = appOf(usePathname());
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [other, setOther] = useState<"nurse" | "admin" | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setOther(null);
    const supabase = supabaseBrowser();
    const login = isPhone(email) ? phoneToEmail(email) : email.trim();
    const { data, error } = await supabase.auth.signInWithPassword({ email: login, password });
    if (error || !data.user) {
      setBusy(false);
      setError(error?.message === "Invalid login credentials" ? t("الإيميل أو الباسورد غلط") : errorText(error));
      return;
    }
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", data.user.id).single();
    const home = profile?.role === "nurse" ? "/nurse" : ["admin", "ops"].includes(profile?.role) ? "/admin" : null;
    if (!home) {
      await supabase.auth.signOut();
      setBusy(false);
      setError(t("الحساب ده مالوش دخول هنا"));
      return;
    }
    // each address signs in its own people only: a nurse account never leaves a session on the management address, or the reverse
    const mine = home === "/nurse" ? "nurse" : "admin";
    if (isSplit() && app !== mine) {
      await supabase.auth.signOut({ scope: "local" });
      setBusy(false);
      setOther(mine);
      return;
    }
    if (home === "/admin") await supabase.rpc("log_activity", { p_kind: "login", p_action: "دخل على لوحة الإدارة", p_details: { device: navigator.userAgent.slice(0, 160) } });
    const next = params.get("next");
    router.replace(next && next.startsWith(home.split("/").slice(0, 2).join("/")) ? next : home);
    router.refresh();
  }

  return (
    <form className="card login-card stack" onSubmit={submit}>
      <div className="login-logo">
        <h1><img src={LOGO[lang].full} alt={t("{brand}")} /></h1>
        <span className="muted">{app === "admin" ? t("دخول الإدارة") : app === "nurse" ? t("دخول الممرضين") : t("أهلاً بيك")}</span>
      </div>
      {other && <div className="alert alert-info">{other === "nurse" ? t("ده دخول الإدارة، وحسابك حساب ممرض. ") : t("ده دخول الممرضين، وحسابك حساب إدارة. ")}
        <a href={`${URLS[other]}/${other}/login`}>{other === "nurse" ? t("افتح دخول الممرضين") : t("افتح دخول الإدارة")}</a></div>}
      {error && <div className="alert alert-danger">{error}</div>}
      <div className="field">
        <label htmlFor="email">{t("رقم الموبايل أو الإيميل")}</label>
        <input id="email" className="input ltr" style={{ display: "block" }} type="text" inputMode="email" autoComplete="username"
          value={email} onChange={(e) => setEmail(e.target.value)} required />
      </div>
      <div className="field">
        <label htmlFor="password">{t("الباسورد")}</label>
        <input id="password" className="input ltr" style={{ display: "block" }} type="password" autoComplete="current-password"
          value={password} onChange={(e) => setPassword(e.target.value)} required />
      </div>
      <button className="btn btn-primary btn-block" disabled={busy}>{busy ? t("بيدخل...") : t("دخول")}</button>
    </form>
  );
}

export default function LoginPage() {
  const { t } = useT();
  const app = appOf(usePathname());
  return (
    <main className="login-wrap">
      <div className="login-col">
        <LangSwitch />
        <Suspense>
          <LoginForm />
        </Suspense>
        {app === "nurse" && <InstallApp name={t("{brand} ممرض")} why={t("الطلبات الجديدة توصلك إشعار حتى لو الموبايل مقفول.")} />}
        {app === "admin" && <InstallApp name={t("إدارة {brand}")} why={t("تفتح الطلبات والروستر بلمسة من شاشة موبايلك.")} />}
      </div>
    </main>
  );
}
