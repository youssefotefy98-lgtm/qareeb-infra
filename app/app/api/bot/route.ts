import { NextResponse } from "next/server";
import { botTurn } from "@/lib/bot";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { SITE_URL } from "@/lib/site";

/**
 * POST { channel: "web" | "whatsapp", session: string, text: string, lat?, lng?, phone? }
 * web: session is a random id the chat window keeps on the visitor's phone.
 * whatsapp: called by n8n with the shared secret; session is the sender's number.
 */
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const channel = b.channel === "whatsapp" ? "whatsapp" : "web";
  if (channel === "whatsapp" && req.headers.get("x-qareeb-secret") !== process.env.PUSH_SECRET) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const session = String(b.session || "").replace(/[^a-zA-Z0-9-]/g, "").slice(0, 64);
  if (session.length < 8) return NextResponse.json({ error: "session" }, { status: 400 });
  // the same WhatsApp number sends nurse and management alerts: their replies must not start a booking
  if (channel === "whatsapp") {
    const local = String(b.phone || session).replace(/[^0-9]/g, "").replace(/^20/, "0");
    const db = supabaseAdmin();
    const [{ data: nurse }, { data: staff }] = await Promise.all([
      db.from("nurses").select("full_name").eq("phone", local).maybeSingle(),
      db.from("profiles").select("full_name, role").eq("phone", local).in("role", ["admin", "ops"]).maybeSingle(),
    ]);
    if (staff) return NextResponse.json({ messages: [] });
    if (nurse) return NextResponse.json({ messages: [`أهلاً ${nurse.full_name.split(" ")[0]} 👋 الرقم ده للحجز والإشعارات بس. ردك على الطلبات وخطوات الزيارة من تطبيق قريب: ${SITE_URL}/nurse\nولو محتاج الإدارة كلمنا على طول.`] });
  }
  try {
    const reply = await botTurn(`${channel === "whatsapp" ? "wa" : "web"}:${session}`, channel, String(b.text || ""), {
      lat: typeof b.lat === "number" ? b.lat : undefined, lng: typeof b.lng === "number" ? b.lng : undefined,
      phone: channel === "whatsapp" ? String(b.phone || session) : undefined,
    });
    // WhatsApp has no buttons here: numbered options go inside the text
    if (channel === "whatsapp" && reply.options?.length) {
      const list = reply.options.map((o, i) => `${i + 1}. ${o}`).join("\n");
      return NextResponse.json({ messages: [...reply.messages.slice(0, -1), `${reply.messages.at(-1) ?? ""}\n\n${list}\n\n(ابعت الرقم)`.trim()] });
    }
    return NextResponse.json(reply);
  } catch (e) {
    console.error("bot error", e);
    return NextResponse.json({ messages: ["حصلت مشكلة عندنا. جرّب تاني بعد شوية، أو احجز من الموقع."] }, { status: 200 });
  }
}
