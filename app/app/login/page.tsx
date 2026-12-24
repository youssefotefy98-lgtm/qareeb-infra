"use client";

import { Suspense, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import InstallApp from "@/components/InstallApp";
import { appOf } from "@/lib/install";
import { isPhone, phoneToEmail } from "@/lib/nurse-login";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const supabase = supabaseBrowser();
    const login = isPhone(email) ? phoneToEmail(email) : email.trim();
    const { data, error } = await supabase.auth.signInWithPassword({ email: login, password });
    if (error || !data.user) {
      setBusy(false);
      setError(error?.message === "Invalid login credentials" ? "الإيميل أو الباسورد غلط" : errorText(error));
      return;
    }
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", data.user.id).single();
    const home = profile?.role === "nurse" ? "/nurse" : ["admin", "ops"].includes(profile?.role) ? "/admin" : null;
    if (!home) {
      await supabase.auth.signOut();
      setBusy(false);
      setError("الحساب ده مالوش دخول هنا");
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
        <img src="/logo-mark.svg" alt="" />
        <h1>قريب</h1>
        <span className="muted">أهلاً بيك</span>
      </div>
      {error && <div className="alert alert-danger">{error}</div>}
      <div className="field">
        <label htmlFor="email">رقم الموبايل أو الإيميل</label>
        <input id="email" className="input ltr" style={{ display: "block" }} type="text" inputMode="email" autoComplete="username"
          value={email} onChange={(e) => setEmail(e.target.value)} required />
      </div>
      <div className="field">
        <label htmlFor="password">الباسورد</label>
        <input id="password" className="input ltr" style={{ display: "block" }} type="password" autoComplete="current-password"
          value={password} onChange={(e) => setPassword(e.target.value)} required />
      </div>
      <button className="btn btn-primary btn-block" disabled={busy}>{busy ? "بيدخل..." : "دخول"}</button>
    </form>
  );
}

export default function LoginPage() {
  const app = appOf(usePathname());
  return (
    <main className="login-wrap">
      <div className="login-col">
        <Suspense>
          <LoginForm />
        </Suspense>
        {app === "nurse" && <InstallApp name="قريب ممرض" why="الطلبات الجديدة توصلك إشعار حتى لو الموبايل مقفول." />}
        {app === "admin" && <InstallApp name="إدارة قريب" why="تفتح الطلبات والروستر بلمسة من شاشة موبايلك." />}
      </div>
    </main>
  );
}
