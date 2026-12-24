import "server-only";
import { SYSTEM_MESSAGE, brainFacts, maskPhones, parseBrain, type BrainContext, type BrainReply } from "@/lib/bot-brain";

/**
 * Calls the model through n8n ("Qareeb 09 - Bot Brain"), which holds the OpenRouter key.
 * Returns null on any failure or when the hourly limit is reached: the bot then goes on with its fixed questions.
 */
const URL_ = process.env.BOT_BRAIN_URL || "http://n8n-n8n-1:5678/webhook/qareeb-bot-brain";
const PER_HOUR = { all: 400, one: 60 };   // cost guard: a flood falls back to the fixed questions
const used = new Map<string, number[]>();

function allowed(key: string, max: number) {
  const since = Date.now() - 3600000;
  const list = (used.get(key) || []).filter((t) => t > since);
  if (list.length >= max) { used.set(key, list); return false; }
  list.push(Date.now()); used.set(key, list);
  if (used.size > 5000) for (const [k, v] of used) if (!v.some((t) => t > since)) used.delete(k);
  return true;
}

export type Turn = { r: "u" | "b"; t: string };

export async function askBrain(ctx: BrainContext, history: Turn[], text: string, who: string): Promise<BrainReply | null> {
  if (process.env.BOT_BRAIN_URL === "off" || !allowed(who, PER_HOUR.one) || !allowed("*", PER_HOUR.all)) return null;
  try {
    const r = await fetch(URL_, {
      method: "POST", signal: AbortSignal.timeout(20000),
      headers: { "Content-Type": "application/json", "x-qareeb-secret": process.env.PUSH_SECRET || "" },
      body: JSON.stringify({
        messages: [
          { role: "system", content: SYSTEM_MESSAGE },
          { role: "system", content: brainFacts(ctx) },
          ...history.map((h) => ({ role: h.r === "u" ? "user" : "assistant", content: maskPhones(h.t) })),
          { role: "user", content: maskPhones(text) },
        ],
      }),
    });
    if (!r.ok) throw new Error(`brain ${r.status}`);
    const j = (await r.json()) as { content?: string };
    const out = parseBrain(String(j.content || ""));
    if (!out) console.error("bot brain: unusable answer");
    return out;
  } catch (e) {
    console.error("bot brain failed", (e as Error).message);
    return null;
  }
}
