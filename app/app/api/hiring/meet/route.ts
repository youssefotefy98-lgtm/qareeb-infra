import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

/** n8n (after creating the Google Calendar event) stores the Meet link: POST { applicant_id, link, event_id } */
export async function POST(req: Request) {
  if (!process.env.PUSH_SECRET || req.headers.get("x-qareeb-secret") !== process.env.PUSH_SECRET) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  if (!/^[0-9a-f-]{36}$/i.test(String(b.applicant_id || ""))) return NextResponse.json({ error: "applicant_id" }, { status: 400 });
  const { error } = await supabaseAdmin().rpc("set_interview_meet", { p_applicant: b.applicant_id, p_link: String(b.link || ""), p_event: String(b.event_id || "") });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
