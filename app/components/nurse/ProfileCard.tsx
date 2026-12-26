"use client";

import "@/app/providers.css";
import { useState } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import ProviderCard from "@/components/customer/ProviderCard";
import { usePresence } from "@/components/nurse/PresenceCard";
import { isFemale } from "@/lib/providers";

/** How complete the profile is, what is missing, and exactly what a family sees */
export default function ProfileCard() {
  const supabase = supabaseBrowser();
  const { p, reload } = usePresence();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!p) return null;
  const g = (a: string, b: string) => (isFemale(p.card) ? a : b);
  const s = p.steps, all = Object.values(s), percent = Math.round((all.filter(Boolean).length / all.length) * 100);

  async function photo(f: File) {
    setBusy(true); setError("");
    const { data: { user } } = await supabase.auth.getUser();
    const path = `${user?.id}/${Date.now()}.${(f.type.split("/")[1] || "jpg").replace("jpeg", "jpg")}`;
    const up = await supabase.storage.from("avatars").upload(path, f, { contentType: f.type, upsert: true });
    const set = up.error ? up : await supabase.rpc("set_my_avatar", { p_path: path });
    setBusy(false);
    if (set.error) setError(errorText(set.error)); else reload();
  }
  const ok = <span className="ok">✓ تمام</span>;
  return (
    <div className="m-card stack">
      <div className="row-between"><b>ملفك مكتمل {percent}%</b>{p.times_chosen > 0 && <span className="chip chip-brand">اختاروك {p.times_chosen} مرة الشهر ده</span>}</div>
      <div className="steps" aria-hidden>{all.map((_, i) => <span key={i} className={i < all.filter(Boolean).length ? "on" : ""} />)}</div>
      {percent < 100 && <div className="small muted">العميل بيختار مقدم الخدمة بنفسه، والملف الكامل بيظهر له الأول.</div>}
      <ul className="pf-steps">
        <li><span>الورق متراجع</span>{s.docs ? ok : <a className="btn btn-sm" href="#docs">{g("كمّلي", "كمّل")} الورق</a>}</li>
        <li><span>صورة واضحة لوشك</span>
          <label className={"btn btn-sm" + (s.photo ? "" : " btn-primary")} style={{ cursor: "pointer" }}>{busy ? "بيرفع..." : s.photo ? "✓ غيّرها" : "ارفع صورة"}
            <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) photo(f); }} /></label></li>
        <li><span>شهادة الخبرة</span>{s.experience ? ok : p.experience === "pending" ? <span className="small muted">بتتراجع</span> : <a className="btn btn-sm btn-primary" href="#experience">ارفعها</a>}</li>
        <li><span>مكان السكن</span>{s.home ? ok : <a className="btn btn-sm" href="#home">{g("حدديه", "حدده")}</a>}</li>
        <li><span>جدول مؤكد</span>{s.schedule ? ok : <Link className="btn btn-sm" href="/nurse/availability">{g("سجّلي", "سجّل")} أيامك</Link>}</li>
      </ul>
      {error && <div className="alert alert-danger small">{error}</div>}
      <div>
        <div className="small muted" style={{ marginBottom: 6 }}>العميل بيشوفك كده:</div>
        <div className="m-card" style={{ background: "var(--surface)" }}><ProviderCard p={{ ...p.card, online: !!p.online_until }} /></div>
        <div className="small muted" style={{ marginTop: 6 }}>رقمك واسمك الكامل وعنوانك مش بيظهروا له.</div>
      </div>
    </div>
  );
}
