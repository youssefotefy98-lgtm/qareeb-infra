import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";

const URL_ = process.env.BOT_ALERT_URL || "http://n8n-n8n-1:5678/webhook/qareeb-bot-handoff";

/** Saves the hand-off and alerts management on WhatsApp through n8n. True when the alert was accepted. */
export async function alertTeam(h: { session: string; channel: "web" | "whatsapp"; kind: "human" | "complaint" | "emergency"; phone: string | null; name?: string; code?: number; text: string }): Promise<boolean> {
  const db = supabaseAdmin();
  // one alert per conversation and kind every 10 minutes, unless a phone number has just been added
  const { data: last } = await db.from("bot_handoffs").select("id, alerted, phone").eq("session_id", h.session).eq("kind", h.kind)
    .is("closed_at", null)   // a request management already closed is finished: the next one is new
    .gt("created_at", new Date(Date.now() - 600000).toISOString()).order("id", { ascending: false }).limit(1).maybeSingle();
  if (last && last.alerted && (last.phone || !h.phone)) return true;
  // the number arrived after the request: it completes the same row
  const { data: row, error } = last && !last.phone && h.phone
    ? await db.from("bot_handoffs").update({ phone: h.phone }).eq("id", last.id).select("id").single()
    : last && !last.phone ? { data: { id: last.id }, error: null }
    : await db.from("bot_handoffs").insert({ session_id: h.session, channel: h.channel, kind: h.kind, phone: h.phone, reason: h.text.slice(0, 300) }).select("id").single();
  if (error) console.error("handoff not saved", error.message);
  // no way to call back yet: the number is being asked for
  if (!h.phone) return false;
  try {
    const r = await fetch(URL_, {
      method: "POST", signal: AbortSignal.timeout(6000),
      headers: { "Content-Type": "application/json", "x-qareeb-secret": process.env.PUSH_SECRET || "" },
      body: JSON.stringify({ kind: h.kind, channel: h.channel, phone: h.phone, name: h.name || null, code: h.code || null, text: h.text.slice(0, 300) }),
    });
    if (!r.ok) throw new Error(String(r.status));
    if (row) await db.from("bot_handoffs").update({ alerted: true }).eq("id", row.id);
    return true;
  } catch (e) { console.error("handoff alert failed", (e as Error).message); return false; }
}
