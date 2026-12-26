import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { foreignPage } from "@/lib/request-guard";
import { errorText } from "@/lib/format";

/** The customer's ID photo: open (a link that lasts one minute), check, or remove. The database decides who may and writes it down. */
export async function POST(req: Request) {
  const no = foreignPage(req); if (no) return no;
  const b = await req.json().catch(() => ({}));
  const supabase = await supabaseServer();          // as the signed-in user, never as the server
  const { data: path, error } = await supabase.rpc("admin_customer_id", { p_request: b.id, p_action: b.action });
  if (error) return NextResponse.json({ error: errorText(error) }, { status: 400 });
  const files = supabaseAdmin().storage.from("customer-ids");
  if (b.action === "open") {
    const { data, error: e } = await files.createSignedUrl(path as string, 60);
    if (e || !data) return NextResponse.json({ error: "الصورة مافتحتش، جرّب تاني" }, { status: 502 });
    // the browser reaches storage by its public address, not the one inside the server
    return NextResponse.json({ url: data.signedUrl.replace(process.env.SUPABASE_INTERNAL_URL || "\0", process.env.NEXT_PUBLIC_SUPABASE_URL || "") }, { headers: { "Cache-Control": "no-store" } });
  }
  if (b.action === "remove") {
    const { error: e } = await files.remove([path as string]);
    if (e) { console.error("ID photo left behind", e.message); return NextResponse.json({ error: "الصورة اتشالت من الطلب، بس الملف نفسه مااتمسحش. بلّغ الدعم الفني" }, { status: 502 }); }
  }
  return NextResponse.json({ ok: true });
}
