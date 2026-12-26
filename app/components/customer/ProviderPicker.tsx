"use client";

import "@/app/providers.css";
import { useState } from "react";
import ProviderCard from "@/components/customer/ProviderCard";
import type { Provider } from "@/lib/providers";
import { useT } from "@/components/I18n";

/** The ones free at the family's time. `value`: an id, null = "choose for me", undefined = nothing picked yet */
export default function ProviderPicker({ list, value, onPick, only, onOnly, sessions = 1, wish = "", forMe = true }: {
  list: Provider[]; value: string | null | undefined; onPick: (id: string | null) => void; only: boolean; onOnly: (v: boolean) => void;
  sessions?: number; wish?: string; forMe?: boolean;
}) {
  const { t } = useT();
  const has = (g: string) => list.some((p) => p.gender === g);
  const both = has("female") && has("male");
  const [gender, setGender] = useState(both && (wish === "female" || wish === "male") ? wish : "");
  const shown = list.filter((p) => !gender || !both || p.gender === gender);
  const picked = list.find((p) => p.id === value);
  return (
    <div className="stack" style={{ gap: 10 }}>
      {both && (
        <div className="seg" role="group" aria-label={t("راجل ولا ست")} style={{ gridTemplateColumns: "repeat(3, 1fr)", margin: 0 }}>
          {[["", t("الكل")], ["female", t("ستات")], ["male", t("رجالة")]].map(([k, l]) => <button key={k} type="button" aria-pressed={gender === k} className={gender === k ? "on" : ""} onClick={() => setGender(k)}>{l}</button>)}
        </div>
      )}
      <div className="stack" style={{ gap: 8 }} role="radiogroup" aria-label={t("المتاحين في ميعادك")}>
        {shown.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={value === p.id} className={"m-card pv-pick" + (value === p.id ? " on" : "")} onClick={() => onPick(p.id)}>
            <ProviderCard p={p} sessions={sessions} />
          </button>
        ))}
        {forMe && (
          <button type="button" role="radio" aria-checked={value === null} className={"m-card pv-pick" + (value === null ? " on" : "")} onClick={() => onPick(null)}>
            <span><b>{t("اختاروا لي إنتم")}</b><span className="small muted" style={{ display: "block" }}>{t("بنسأل أنسب المتاحين، وأول واحد يوافق بييجي لك.")}</span></span>
          </button>
        )}
      </div>
      {picked && (
        <label className="check" style={{ alignItems: "flex-start", gap: 10 }}>
          <input type="checkbox" checked={only} onChange={(e) => onOnly(e.target.checked)} style={{ marginTop: 5 }} />
          <span className="small">{t("عايز {name} بس. من غير العلامة دي، لو اعتذر عن الميعاد بنسأل أقرب حد متاح عشان ماتستناش.", { name: picked.name.split(" ")[0] })}</span>
        </label>
      )}
    </div>
  );
}
