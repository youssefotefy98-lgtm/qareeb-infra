import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { foreignPage } from "@/lib/request-guard";
import { errorText } from "@/lib/format";

/** Deletes a request for good. The database decides who may and records it; the photos and receipts go after it. */
export async function DELETE(req: Request) {
  const no = foreignPage(req); if (no) return no;
  const b = await req.json().catch(() => ({}));
  const supabase = await supabaseServer();          // as the signed-in user, never as the server
  const { data, error } = await supabase.rpc("delete_request", { p_request: b.id, p_with_customer: b.with_customer === true });
  if (error) return NextResponse.json({ error: errorText(error) }, { status: 400 });
  const done = data as { code: number; customer_deleted: boolean; files: Record<string, string[]> };
  const admin = supabaseAdmin();
  for (const [bucket, paths] of Object.entries(done.files)) {
    if (!paths.length) continue;
    const { error: e } = await admin.storage.from(bucket).remove(paths);
    if (e) console.error("files left after deleting request", done.code, bucket, e.message);
  }
  return NextResponse.json({ code: done.code, customer_deleted: done.customer_deleted });
}
