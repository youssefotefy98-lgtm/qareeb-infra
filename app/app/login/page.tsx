"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";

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
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error || !data.user) {
      setBusy(false);
      setError(error?.message === "Invalid login credentials" ? "الإيميل أو الباسورد غلط" : errorText(error));
      return;
    }
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", data.user.id).single();
    if (!profile || !["admin", "ops"].includes(profile.role)) {
      await supabase.auth.signOut();
      setBusy(false);
      setError("الحساب ده مش حساب إدارة");
      return;
    }
    router.replace(params.get("next") || "/admin/requests");
    router.refresh();
  }

  return (
    <form className="card login-card stack" onSubmit={submit}>
      <div className="login-logo">
        <img src="/logo-mark.svg" alt="" />
        <h1>قريب</h1>
        <span className="muted">لوحة الإدارة</span>
      </div>
      {error && <div className="alert alert-danger">{error}</div>}
      <div className="field">
        <label htmlFor="email">الإيميل</label>
        <input id="email" className="input ltr" style={{ display: "block" }} type="email" autoComplete="username"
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
  return (
    <main className="login-wrap">
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}
