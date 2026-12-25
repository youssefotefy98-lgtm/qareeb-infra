import { supabaseBrowser } from "@/lib/supabase/client";

/**
 * Where a visitor came from, kept on their own phone for 30 days and sent only with a booking they make.
 * A tracked link (/go/<code> lands here with ?s=<code>) beats the page they came from; the newest link wins.
 */
type Origin = { code?: string; auto?: string; at: number };
const KEY = "qareeb_from", DAYS = 30;

/** What the customer can answer to "عرفتنا منين؟" */
export const SAID: [string, string][] = [
  ["friend", "من حد أعرفه"], ["facebook", "فيسبوك"], ["google", "بحث جوجل"], ["maps", "خرايط جوجل"], ["group", "جروب على فيسبوك"],
  ["instagram", "إنستجرام"], ["tiktok", "تيك توك"], ["ai", "ChatGPT أو مساعد ذكي"], ["partner", "صيدلية أو دكتور"], ["other", "حاجة تانية"],
];

function guess(): string | undefined {
  const q = new URLSearchParams(window.location.search);
  const from = `${q.get("utm_source") || ""} ${document.referrer ? new URL(document.referrer).hostname : ""}`.toLowerCase();
  if (/chatgpt|openai|perplexity|gemini\.google|copilot|claude\.ai/.test(from)) return "ai";
  if (q.has("fbclid") || /facebook|fb\.com|fb\.me/.test(from)) return "facebook";
  if (/instagram/.test(from)) return "instagram";
  if (q.has("ttclid") || /tiktok/.test(from)) return "tiktok";
  if (/(^|\s|\.)google\./.test(from)) return "google";
  if (/whatsapp|wa\.me/.test(from)) return "whatsapp";
}

function read(): Origin | null {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || "null") as Origin | null;
    return o && Date.now() - o.at < DAYS * 86400000 ? o : null;
  } catch { return null; }
}

/** Runs once on every public page opened from outside */
export function noteOrigin() {
  try {
    const url = new URL(window.location.href);
    const code = (url.searchParams.get("s") || "").toLowerCase();
    if (/^[a-z0-9][a-z0-9-]{1,23}$/.test(code)) {
      localStorage.setItem(KEY, JSON.stringify({ code, at: Date.now() }));
      // someone who copies the address should not pass the code on
      url.searchParams.delete("s");
      window.history.replaceState(window.history.state, "", url);
      return;
    }
    const auto = guess();
    if (auto && !read()) localStorage.setItem(KEY, JSON.stringify({ auto, at: Date.now() }));
  } catch { /* private window: nothing is kept */ }
}

export const cameByLink = () => !!read()?.code;

/** After a booking. Never awaited and never shown: a booking does not depend on it. */
export function sendOrigin(token: string, said?: string) {
  const o = read();
  if (!o && !said) return;
  supabaseBrowser().rpc("set_request_origin", { p_token: token, p_code: o?.code || null, p_said: said || null, p_auto: o?.auto || null }).then(() => {}, () => {});
}
