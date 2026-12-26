"use client";

import { useEffect, useState } from "react";
import { appOf } from "@/lib/install";
import { useT } from "@/components/I18n";

type How = "button" | "ios" | "menu";

/**
 * "Install the app" card. Chrome: a button that opens the install dialog. iPhone: the two taps to add it to the home screen.
 * Android without an offer from Chrome: the browser-menu steps. That is the normal case for the nurse and admin apps on a
 * phone that already has the customer app, because its scope "/" covers theirs.
 * Hidden inside the installed app, after installing, and once dismissed. Also registers the service worker (push).
 */
export default function InstallApp({ name, why }: { name: string; why: string }) {
  const { t } = useT();
  const [how, setHow] = useState<How | null>(null);
  const key = `qareeb-install-dismissed:${name}`;
  const hide = () => { try { localStorage.setItem(key, "1"); } catch { /* private mode */ } setHow(null); };

  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone;
    let dismissed = false;
    try { dismissed = localStorage.getItem(key) === "1"; } catch { /* private mode */ }
    if (standalone || dismissed) return;
    const ua = navigator.userAgent;
    const inApp = /; wv\)|FBAN|FBAV|Instagram/i.test(ua); // pages opened inside other apps cannot install
    const onOffer = () => { if (window.__install?.app === appOf(location.pathname)) setHow("button"); };
    const onInstalled = () => { try { localStorage.setItem(key, "1"); } catch { /* private mode */ } setHow(null); };
    if (/iphone|ipad|ipod/i.test(ua) && !inApp) setHow("ios");
    onOffer();
    const later = setTimeout(() => { if (/android/i.test(ua) && !inApp) setHow((h) => h || "menu"); }, 3000);
    window.addEventListener("qareeb-install", onOffer);
    window.addEventListener("appinstalled", onInstalled);
    return () => { clearTimeout(later); window.removeEventListener("qareeb-install", onOffer); window.removeEventListener("appinstalled", onInstalled); };
  }, [key]);

  async function install() {
    const offer = window.__install?.event;
    if (!offer) return setHow("menu");
    await offer.prompt();
    const { outcome } = await offer.userChoice;
    window.__install = undefined; // an offer works once
    if (outcome === "accepted") hide(); else setHow("menu");
  }

  if (!how) return null;
  return (
    <div className="m-card install-card" role="region" aria-label={t("ثبّت تطبيق {name}", { name })}>
      <div className="row-between" style={{ alignItems: "flex-start", gap: 8 }}>
        <div>
          <b>{t("📲 ثبّت تطبيق {name} على موبايلك", { name })}</b>
          <div className="small muted" style={{ marginTop: 4, lineHeight: 1.7 }}>
            {why}
            {how === "ios" && <>{" "}{t("اضغط زرار المشاركة في المتصفح، وبعدين")}{" "}<b>{t("«إضافة إلى الشاشة الرئيسية»")}</b>.</>}
            {how === "menu" && <>{" "}{t("افتح قايمة المتصفح")}{" "}<b>⋮</b>{t("، وبعدين")}{" "}<b>{t("«إضافة إلى الشاشة الرئيسية»")}</b>.</>}
          </div>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" aria-label={t("إخفاء")} onClick={hide}>✕</button>
      </div>
      {how === "button" && <button type="button" className="btn btn-primary btn-sm" style={{ marginTop: 8 }} onClick={install}>{t("ثبّت التطبيق")}</button>}
    </div>
  );
}
