import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { settlePayment, signed } from "@/lib/card";

/** PayTabs tells us an order moved. We check it is really them, then ask them for the result */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!signed(raw, req.headers.get("signature"))) return new NextResponse(null, { status: 401 });
  let id = "";
  try { id = String(JSON.parse(raw).cart_id || ""); } catch { /* refused below */ }
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse(null, { status: 400 });
  const db = supabaseAdmin();
  const { data: op } = await db.from("card_ops").select("kind").eq("id", id).maybeSingle();
  if (op?.kind !== "charge") return NextResponse.json({ ok: true });      // refunds are followed from the management page
  try { await settlePayment(db, id); } catch (e) { console.error("card callback", id, e); return new NextResponse(null, { status: 500 }); }
  return NextResponse.json({ ok: true });
}
