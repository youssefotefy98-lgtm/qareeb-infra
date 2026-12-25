import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

/** n8n "Qareeb 08" saves the week's drafts and steps: POST { posts: [...], actions: [...] }. Running it twice adds nothing twice. */
export async function POST(req: Request) {
  if (!process.env.PUSH_SECRET || req.headers.get("x-qareeb-secret") !== process.env.PUSH_SECRET) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  if (!Array.isArray(b.posts) && !Array.isArray(b.actions)) return NextResponse.json({ error: "posts or actions" }, { status: 400 });
  const { data, error } = await supabaseAdmin().rpc("save_marketing_week", { p: { posts: b.posts || [], actions: b.actions || [] } });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true, ...(data as object) });
}
