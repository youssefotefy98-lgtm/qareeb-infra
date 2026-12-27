"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { clock } from "@/lib/journey";
import ProviderCard from "@/components/customer/ProviderCard";
import Papers from "@/components/customer/Papers";
import ProviderPicker from "@/components/customer/ProviderPicker";
import { type PaperKind, type Provider, type SeenProvider, isFemale } from "@/lib/providers";
import { useT } from "@/components/I18n";

/** Tracking page, until the booking is confirmed: who is being asked, and picking or changing the person */
export default function ChosenProvider({ token, seen, papers = [], canChoose, sessions, onDone }: {
  token: string; seen: SeenProvider | null; papers?: { id: string; kind: PaperKind }[]; canChoose: boolean; sessions: number; onDone: () => void;
}) {
  const { t } = useT();
  const supabase = supabaseBrowser();
  const [list, setList] = useState<Provider[] | null>(null);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<string | null | undefined>(undefined);
  const [only, setOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const state = seen?.state;
  const load = useCallback(async () => {
    const { data } = await supabase.rpc("public_provider_options", { p_token: token });
    setList((data as Provider[]) || []);
  }, [supabase, token]);
  useEffect(() => { if (canChoose) load(); }, [canChoose, load, state, seen?.id]);

  async function choose() {
    setBusy(true); setError("");
    const { error } = await supabase.rpc("public_choose_provider", { p_token: token, p_provider: value, p_only: only });
    setBusy(false);
    if (error) { setError(errorText(error)); setValue(undefined); load(); return; }
    setOpen(false); setValue(undefined); onDone();
  }

  const f = seen && isFemale(seen);
  const first = seen?.name.split(" ")[0];
  const others = (list || []).filter((p) => p.id !== seen?.id || state === "declined");
  const picking = canChoose && others.length > 0 && (open || state === "declined" || !seen);
  if (!seen && !picking) return null;
  return (
    <div className="m-card stack">
      {seen && (
        <>
          <b>{state === "accepted" ? (f ? t("وافقت تيجي لك") : t("وافق ييجي لك")) : state === "declined" ? t(f ? "{name} مش متاحة في ميعادك" : "{name} مش متاح في ميعادك", { name: first }) : t("اخترت {name}", { name: first })}</b>
          {state !== "declined" && <ProviderCard p={seen} />}
          {state === "asked" && <div className="small muted">{seen.until ? t(f ? "وصلها طلبك، وهترد قبل {until}." : "وصله طلبك، وهيرد قبل {until}.", { until: clock(seen.until) }) : t(f ? "وصلها طلبك." : "وصله طلبك.")}</div>}
          {state === "declined" && <div className="small muted">{others.length ? (seen.only ? t("اختار حد تاني من المتاحين:") : t("بنسأل أقرب حد متاح دلوقتي. ولو تحب تختار بنفسك:")) : t("بندوّر لك على حد مناسب، وهنبلغك أول ما نلاقيه.")}</div>}
          {state === "accepted" && <div className="small" style={{ color: "var(--success)" }}>{t(f ? "✓ راجعنا ورقها" : "✓ راجعنا ورقه")}</div>}
          {papers.length > 0 && <Papers token={token} list={papers} />}
        </>
      )}
      {!seen && <b>{t("تحب تختار مين ييجي لك؟")}</b>}
      {seen && canChoose && state === "asked" && !open && others.length > 0 && <button type="button" className="btn btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => setOpen(true)}>{t("اختار حد تاني")}</button>}
      {error && <div className="alert alert-danger small">{error}</div>}
      {picking && (
        <>
          <ProviderPicker list={others} value={value} onPick={setValue} only={only} onOnly={setOnly} sessions={sessions} forMe={false} />
          <button type="button" className="btn btn-primary" disabled={busy || !value} onClick={choose}>{busy ? t("بيتبعت...") : t("ابعت له الطلب")}</button>
        </>
      )}
    </div>
  );
}
