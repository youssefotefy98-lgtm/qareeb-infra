"use client";

import { useEffect } from "react";

/**
 * An installed app can stay in the phone's memory for days. When it comes back to the screen and a newer version
 * is out, reload it. Never after something was typed or picked on this page, so a half-written form is not lost.
 */
export default function KeepFresh() {
  useEffect(() => {
    let mine = "", touched = false;
    const version = () => fetch("/api/version", { cache: "no-store" }).then((r) => r.json()).then((r) => String(r.v || "")).catch(() => "");
    version().then((v) => { mine = v; });
    const onInput = () => { touched = true; };
    const onShow = async () => {
      if (document.visibilityState !== "visible" || touched) return;
      const now = await version();
      if (!mine) mine = now;
      else if (now && now !== mine && !touched) window.location.reload();
    };
    document.addEventListener("input", onInput, true);
    document.addEventListener("visibilitychange", onShow);
    return () => { document.removeEventListener("input", onInput, true); document.removeEventListener("visibilitychange", onShow); };
  }, []);
  return null;
}
