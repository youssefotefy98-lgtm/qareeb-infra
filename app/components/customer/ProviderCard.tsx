"use client";

import "@/app/providers.css";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { PAPERS, type Provider, isFemale, roleText, visitsText, yearsText } from "@/lib/providers";
import { useT } from "@/components/I18n";

/** Photo, name, and what we checked about a provider. The nurse's own app shows the same card as a preview */
export default function ProviderCard({ p, sessions = 1 }: { p: Provider; sessions?: number }) {
  const { t, all } = useT();
  const [broken, setBroken] = useState(false);
  const url = p.avatar ? supabaseBrowser().storage.from("avatars").getPublicUrl(p.avatar).data.publicUrl : null;
  const facts = [
    p.years !== null && t("{years} بشهادة متراجعة", { years: yearsText(p.years) }),
    p.visits > 0 && visitsText(p.visits),
    p.near && t("قريب منك"),
    sessions > 1 && p.days !== undefined && (p.days >= sessions ? t("متاح كل الأيام") : t("متاح {days} من {sessions} أيام", { days: p.days, sessions })),
  ].filter(Boolean) as string[];
  return (
    <span className="pv">
      {url && !broken ? <img className="pv-av" src={url} alt="" onError={() => setBroken(true)} /> : <span className="pv-av" aria-hidden>{p.name.slice(0, 1)}</span>}
      <span className="pv-main">
        <span className="pv-top"><b dir="auto">{p.name}</b>{p.online && <span className="chip chip-success">{isFemale(p) ? t("متاحة دلوقتي") : t("متاح دلوقتي")}</span>}</span>
        <span className="pv-role">{roleText(p)}{p.rating ? <> · <span className="pv-star">★</span>{" "}{t("{rating} ({ratings} تقييم)", { rating: p.rating, ratings: p.ratings })}</> : ""}</span>
        {facts.length > 0 && <span className="pv-facts">{facts.map((x) => <span key={x}>{x}</span>)}</span>}
        {!!p.papers?.length && <span className="small" style={{ color: "var(--success)" }}>{t("✓ راجعنا: {x}", { x: p.papers.map((k) => all(PAPERS)[k]).join(t("، ")) })}</span>}
        {p.review && <span className="pv-review">«{p.review}»</span>}
      </span>
    </span>
  );
}
