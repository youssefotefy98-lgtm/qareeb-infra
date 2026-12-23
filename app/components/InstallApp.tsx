"use client";

import { useEffect, useState } from "react";

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

/**
 * "Install the app" card. Android/desktop Chrome: a button that opens the install dialog.
 * iPhone Safari: the two taps to add it to the home screen. Hidden inside the installed app and once dismissed.
 * Also registers the service worker (push notifications, and browsers want one before installing).
 */
export default function InstallApp({ name, why }: { name: string; why: string }) {
  const [prompt, setPrompt] = useState<PromptEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [hidden, setHidden] = useState(true);
  const key = `qareeb-install-dismissed:${name}`;

  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone;
    let dismissed = false;
    try { dismissed = localStorage.getItem(key) === "1"; } catch { /* private mode */ }
    if (standalone || dismissed) return;
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent);
    if (isIos) { setIos(true); setHidden(false); }
    const onPrompt = (e: Event) => { e.preventDefault(); setPrompt(e as PromptEvent); setHidden(false); };
    const onInstalled = () => setHidden(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, [key]);

  if (hidden || (!prompt && !ios)) return null;
  const dismiss = () => { try { localStorage.setItem(key, "1"); } catch { /* ignore */ } setHidden(true); };
  return (
    <div className="m-card install-card" role="region" aria-label={`ثبّت تطبيق ${name}`}>
      <div className="row-between" style={{ alignItems: "flex-start", gap: 8 }}>
        <div>
          <b>📲 ثبّت تطبيق {name} على موبايلك</b>
          <div className="small muted" style={{ marginTop: 4, lineHeight: 1.7 }}>
            {ios ? <>اضغط زرار المشاركة <b>⬆️</b> تحت، وبعدين <b>«إضافة إلى الشاشة الرئيسية»</b>. {why}</> : why}
          </div>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" aria-label="إخفاء" onClick={dismiss}>✕</button>
      </div>
      {prompt && (
        <button type="button" className="btn btn-primary btn-sm" style={{ marginTop: 8 }}
          onClick={async () => { await prompt.prompt(); const c = await prompt.userChoice; if (c.outcome === "accepted") setHidden(true); setPrompt(null); }}>
          ثبّت التطبيق
        </button>
      )}
    </div>
  );
}
