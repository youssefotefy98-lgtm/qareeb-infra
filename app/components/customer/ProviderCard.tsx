"use client";

import "@/app/providers.css";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { type Provider, isFemale, roleText, visitsText, yearsText } from "@/lib/providers";
import { BRAND } from "@/lib/site";

/** Photo, name, and what we checked about a provider. The nurse's own app shows the same card as a preview */
export default function ProviderCard({ p, sessions = 1 }: { p: Provider; sessions?: number }) {
  const [broken, setBroken] = useState(false);
  const url = p.avatar ? supabaseBrowser().storage.from("avatars").getPublicUrl(p.avatar).data.publicUrl : null;
  const facts = [
    p.years !== null && `${yearsText(p.years)} بشهادة متراجعة`,
    p.visits > 0 && visitsText(p.visits),
    p.near && `${BRAND.ar} منك`,
    sessions > 1 && p.days !== undefined && (p.days >= sessions ? "متاح كل الأيام" : `متاح ${p.days} من ${sessions} أيام`),
  ].filter(Boolean) as string[];
  return (
    <span className="pv">
      {url && !broken ? <img className="pv-av" src={url} alt="" onError={() => setBroken(true)} /> : <span className="pv-av" aria-hidden>{p.name.slice(0, 1)}</span>}
      <span className="pv-main">
        <span className="pv-top"><b>{p.name}</b>{p.online && <span className="chip chip-success">{isFemale(p) ? "متاحة" : "متاح"} دلوقتي</span>}</span>
        <span className="pv-role">{roleText(p)}{p.rating ? <> · <span className="pv-star">★</span> {p.rating} ({p.ratings} تقييم)</> : ""}</span>
        {facts.length > 0 && <span className="pv-facts">{facts.map((x) => <span key={x}>{x}</span>)}</span>}
        {p.review && <span className="pv-review">«{p.review}»</span>}
      </span>
    </span>
  );
}
