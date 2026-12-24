export type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
declare global { interface Window { __install?: { app: string; event: InstallPrompt } } }

/** Which of the three installable apps an address belongs to */
export const appOf = (path: string) => (path.match(/^\/(nurse|admin)(\/|$)/)?.[1] || "customer") as "customer" | "nurse" | "admin";

/**
 * Chrome offers installation once per page load, often before React is up, so this runs inline in the page itself
 * and keeps the offer for the install card. Same rule as appOf().
 */
export const CATCH_INSTALL = `addEventListener("beforeinstallprompt",function(e){e.preventDefault();var m=location.pathname.match(/^\\/(nurse|admin)(\\/|$)/);window.__install={app:m?m[1]:"customer",event:e};dispatchEvent(new Event("qareeb-install"))})`;
