"use client";

import type { ReactNode } from "react";
import { STEPS } from "@/lib/hiring";
import { useT } from "@/components/I18n";

/**
 * The five onboarding steps, top to bottom. Finished steps are ticked, the current one is open with what to do now,
 * the coming ones say what they are. `current` is 0 to 4, or 5 when everything is done.
 */
export default function StepTrack({ current, notes = {}, children }: { current: number; notes?: Record<number, string>; children?: ReactNode }) {
  const { t, all } = useT();
  return (
    <ol className="ob-track" aria-label={t("خطوات الانضمام")}>
      {all(STEPS).map((s, i) => {
        const state = i < current ? "done" : i === current ? "now" : "next";
        return (
          <li key={s.title} className={"ob-step " + state} aria-current={state === "now" ? "step" : undefined}>
            <span className="ob-dot" aria-hidden>{state === "done" ? "✓" : i + 1}</span>
            <div className="ob-body">
              <div className="ob-title">{s.title}{state === "now" && <span className="chip chip-brand">{t("إنت هنا")}</span>}</div>
              <div className="small muted">{notes[i] || (state === "done" ? t("خلصت") : s.what)}</div>
              {state === "now" && children && <div className="ob-now stack">{children}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
