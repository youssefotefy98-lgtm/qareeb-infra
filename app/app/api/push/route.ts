import { NextResponse } from "next/server";
import * as webpush from "web-push";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { normalizePhone } from "@/lib/nurse-login";

// Called by n8n (inside the server) to notify a nurse's devices.
// Body: { phone, title, body, url?, tag? }  Header: x-qareeb-secret
export async function POST(req: Request) {
  if (!process.env.PUSH_SECRET || req.headers.get("x-qareeb-secret") !== process.env.PUSH_SECRET) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const { phone, title, body, url, tag } = await req.json();
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:youssefotefy98@gmail.com",
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
    process.env.VAPID_PRIVATE_KEY!,
  );
  const admin = supabaseAdmin();
  const { data: nurse } = await admin.from("nurses").select("profile_id").eq("phone", normalizePhone(String(phone || ""))).maybeSingle();
  if (!nurse?.profile_id) return NextResponse.json({ sent: 0, reason: "no account" });
  const { data: subs } = await admin.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("profile_id", nurse.profile_id);

  let sent = 0;
  const payload = JSON.stringify({ title, body, url: url || "/nurse", tag });
  for (const s of subs || []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600, urgency: "high" });
      sent++;
      await admin.from("push_subscriptions").update({ last_ok_at: new Date().toISOString() }).eq("id", s.id);
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await admin.from("push_subscriptions").delete().eq("id", s.id); // device unsubscribed
    }
  }
  return NextResponse.json({ sent, devices: subs?.length || 0 });
}
