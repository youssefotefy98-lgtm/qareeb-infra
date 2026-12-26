import { NextResponse } from "next/server";
import { DANGER_TEXT, botTurn, staffTookOver } from "@/lib/bot";
import { forHiring, isDanger } from "@/lib/bot-brain";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { BRAND, NURSE_URL, SITE_URL } from "@/lib/site";
import { saveReceipt } from "@/lib/receipts";
import { hiringTurn } from "@/lib/hiring-bot";
import { errorText } from "@/lib/format";
import { visitorIp } from "@/lib/request-guard";
import { takeCode } from "@/lib/marketing-links";

/** People split one thought over several quick WhatsApp messages: wait for the last one and answer them together */
const waiting = new Map<string, { n: number; texts: string[] }>();
async function collect(session: string, text: string): Promise<string | null> {
  const w = waiting.get(session) || { n: 0, texts: [] };
  w.n += 1; w.texts.push(text); waiting.set(session, w);
  const mine = w.n;
  await new Promise((r) => setTimeout(r, Number(process.env.BOT_WAIT_MS ?? 3500)));
  if (w.n !== mine) return null;
  waiting.delete(session);
  return w.texts.join("\n");
}
/** One message at a time per conversation, so two answers never overwrite each other */
const queue = new Map<string, Promise<unknown>>();
function inTurn<T>(session: string, work: () => Promise<T>): Promise<T> {
  const run = (queue.get(session) || Promise.resolve()).catch(() => {}).then(work);
  const tail = run.catch(() => {}).finally(() => { if (queue.get(session) === tail) queue.delete(session); });
  queue.set(session, tail);
  return run;
}
// these are phrases the bot understands anywhere, not numbered answers to its question
const PHRASES = ["نكمّل الحجز", "كلم حد", "طلب جديد"];

/**
 * POST { channel: "web" | "whatsapp", session: string, text: string, lat?, lng?, phone? }
 * web: session is a random id the chat window keeps on the visitor's phone.
 * whatsapp: called by n8n with the shared secret; session is the sender's number.
 *   event "staff_reply": management wrote to this customer from the phone, so the bot goes quiet.
 *   voice: true when text is a transcript (empty when it could not be understood).
 */
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const channel = b.channel === "whatsapp" ? "whatsapp" : "web";
  if (channel === "whatsapp" && (!process.env.PUSH_SECRET || req.headers.get("x-qareeb-secret") !== process.env.PUSH_SECRET)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const session = String(b.session || "").replace(/[^a-zA-Z0-9-]/g, "").slice(0, 64);
  if (session.length < 8) return NextResponse.json({ error: "session" }, { status: 400 });
  if (channel === "whatsapp" && b.event === "staff_reply") { await staffTookOver(`wa:${session}`); return NextResponse.json({ messages: [] }); }
  // hiring assistant: the chat on /join
  if (channel === "web" && b.mode === "hiring" && isDanger(String(b.text || ""))) {
    return NextResponse.json({ messages: [DANGER_TEXT, `الشات ده للتقديم على الشغل بس. لو محتاج ممرض، احجز أو كلمنا من هنا: ${SITE_URL}`] });
  }
  if (channel === "web" && b.mode === "hiring") return NextResponse.json(await hiringTurn(String(b.text || "")));
  // a chat opened from a tracked link: remember the link for this number, and hide the code from the bot
  if (channel === "whatsapp" && typeof b.text === "string") {
    const { text, code } = takeCode(b.text);
    if (code) {
      b.text = text;
      if (b.phone !== "") await supabaseAdmin().rpc("marketing_chat", { p_phone: String(b.phone || session), p_code: code }).then(() => {}, () => {});
    }
  }
  // the same WhatsApp number sends nurse and management alerts: their replies must not start a booking
  if (channel === "whatsapp") {
    const local = String(b.phone || session).replace(/[^0-9]/g, "").replace(/^20/, "0");
    const db = supabaseAdmin();
    const [{ data: nurse }, { data: staff }] = await Promise.all([
      db.from("nurses").select("full_name").eq("phone", local).maybeSingle(),
      db.from("profiles").select("full_name, role").eq("phone", local).in("role", ["admin", "ops"]).maybeSingle(),
    ]);
    if (staff) return NextResponse.json({ messages: [] });
    if (nurse && !isDanger(String(b.text || ""))) return NextResponse.json({ messages: [`أهلاً ${nurse.full_name.split(" ")[0]} 👋 الرقم ده للحجز والإشعارات بس. ردك على الطلبات وخطوات الزيارة من تطبيق ${BRAND.ar}: ${NURSE_URL}/nurse\nولو محتاج الإدارة كلمنا على طول.`] });
  }
  // WhatsApp from someone who applied to work with us, or asks about jobs: the hiring assistant answers
  if (channel === "whatsapp") {
    const local = String(b.phone || session).replace(/[^0-9]/g, "").replace(/^20/, "0");
    const t = String(b.text || "");
    const { data: applicant } = await supabaseAdmin().from("applicants").select("id").eq("phone", local).limit(1).maybeSingle();
    const { data: customer } = await supabaseAdmin().from("customers").select("id").eq("phone", local).maybeSingle();
    const { data: chat } = await supabaseAdmin().from("bot_sessions").select("id").eq("id", `wa:${session}`)
      .gt("updated_at", new Date(Date.now() - 6 * 3600000).toISOString()).maybeSingle();
    if (forHiring(t, { applicant: !!applicant, customer: !!customer, talking: !!chat })) {
      const r = await hiringTurn(t, local);
      const list = r.options?.length ? `\n\n${r.options.map((o, i) => `${i + 1}. ${o}`).join("\n")}` : "";
      return NextResponse.json({ messages: [...r.messages.slice(0, -1), `${r.messages.at(-1) ?? ""}${list}`] });
    }
  }
  // a photo on WhatsApp: the transfer receipt for the customer's latest request
  if (channel === "whatsapp" && typeof b.image_base64 === "string" && b.image_base64.length > 100) {
    return NextResponse.json({ messages: [await whatsappReceipt(String(b.phone || session), b.image_base64, String(b.mimetype || "image/jpeg"))] });
  }
  if (b.voice && !String(b.text || "").trim()) return NextResponse.json({ messages: ["معلش، الرسالة الصوتية ماوصلتش واضحة. ممكن تعيدها أو تكتبلي؟"] });
  try {
    const located = typeof b.lat === "number";
    const text = channel === "whatsapp" && !located ? await collect(session, String(b.text || "")) : String(b.text || "");
    if (text === null) return NextResponse.json({ messages: [] });
    const reply = await inTurn(session, () => botTurn(`${channel === "whatsapp" ? "wa" : "web"}:${session}`, channel, text, {
      lat: typeof b.lat === "number" ? b.lat : undefined, lng: typeof b.lng === "number" ? b.lng : undefined,
      // WhatsApp hides some numbers: phone arrives empty and the bot asks for it
      phone: channel === "whatsapp" && b.phone !== "" ? String(b.phone || session) : undefined,
      who: channel === "web" ? `ip:${visitorIp(req) || session}` : undefined,
    }));
    // WhatsApp has no buttons here: numbered options go inside the text
    if (channel === "whatsapp" && reply.options?.length) {
      if (reply.options.every((o) => PHRASES.includes(o))) {
        return NextResponse.json({ messages: [...reply.messages.slice(0, -1), `${reply.messages.at(-1) ?? ""}\n\n(اكتب ${reply.options.map((o) => `«${o}»`).join(" أو ")})`.trim()] });
      }
      const list = reply.options.map((o, i) => `${i + 1}. ${o}`).join("\n");
      return NextResponse.json({ messages: [...reply.messages.slice(0, -1), `${reply.messages.at(-1) ?? ""}\n\n${list}\n\n(ابعت الرقم)`.trim()] });
    }
    return NextResponse.json(reply);
  } catch (e) {
    console.error("bot error", e);
    return NextResponse.json({ messages: ["حصلت مشكلة عندنا. جرّب تاني بعد شوية، أو احجز من الموقع."] }, { status: 200 });
  }
}

async function whatsappReceipt(phone: string, base64: string, mime: string): Promise<string> {
  const db = supabaseAdmin();
  const { data: open } = await db.rpc("latest_open_request", { p_phone: phone });
  const r = open as { token: string; code: number; total: number; paid: number; deposit_due: number } | null;
  // before the final price nobody is asked to pay, so a photo then is a prescription or a wound, not a receipt
  const { data: t } = r ? await db.rpc("public_track", { p_token: r.token }) : { data: null };
  if (!r || (t as { price_confirmed?: boolean } | null)?.price_confirmed === false) {
    return "وصلتنا الصورة 👍 الفريق هيشوفها هنا في المحادثة. أنا مابقدرش أقرا الصور، فلو دي روشتة اكتبلي المطلوب فيها" + (r ? ` وهنراعيه في طلب #${r.code}.` : " وأنا أكمّل معاك الحجز.");
  }
  const left = Number(r.total) - Number(r.paid);
  if (left <= 0) return `طلب #${r.code} متدفع بالكامل، شكراً ليك 💚`;
  if ((t as { payment?: { card?: boolean } } | null)?.payment?.card) return `الدفع لطلب #${r.code} بالفيزا من لينك المتابعة: ${SITE_URL}/t/${r.token}`;
  const saved = await saveReceipt(db, r.code, Buffer.from(base64, "base64"), mime);
  if (!saved.path) return saved.error || "الصورة ماترفعتش، جرّب تاني";
  // amount is a best guess (the deposit, or what is left); management corrects it when reviewing
  const guess = Number(r.paid) < Number(r.deposit_due) ? Number(r.deposit_due) - Number(r.paid) : left;
  const { error } = await db.rpc("submit_payment", {
    p_token: r.token, p_amount: guess, p_method: "instapay", p_reference: "صورة على واتساب",
    p_receipt: saved.path, p_source: "whatsapp",
  });
  if (error) { await db.storage.from("payment-receipts").remove([saved.path]); return errorText(error); }
  return `✅ استلمنا صورة التحويل لطلب #${r.code}. هنراجعها ونأكدلك هنا خلال دقايق.`;
}
