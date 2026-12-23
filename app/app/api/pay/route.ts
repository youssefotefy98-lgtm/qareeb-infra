import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { saveReceipt, RECEIPT_MAX } from "@/lib/receipts";

/** POST multipart: token, amount, method, reference?, file? — the customer's transfer from the tracking page */
export async function POST(req: Request) {
  const fd = await req.formData().catch(() => null);
  if (!fd) return NextResponse.json({ error: "بيانات ناقصة" }, { status: 400 });
  const token = String(fd.get("token") || "");
  if (!/^[0-9a-f-]{36}$/i.test(token)) return NextResponse.json({ error: "اللينك مش صحيح" }, { status: 400 });
  const amount = Number(fd.get("amount"));
  const method = String(fd.get("method") || "");
  const reference = String(fd.get("reference") || "").slice(0, 120);
  const file = fd.get("file");

  const db = supabaseAdmin();
  const { data: track } = await db.rpc("public_track", { p_token: token });
  if (!track) return NextResponse.json({ error: "الطلب مش موجود" }, { status: 404 });

  let receipt: string | null = null;
  if (file && typeof file === "object" && "arrayBuffer" in file && (file as File).size > 0) {
    const f = file as File;
    if (f.size > RECEIPT_MAX) return NextResponse.json({ error: "الصورة كبيرة، ابعت صورة أصغر من 6 ميجا" }, { status: 400 });
    const r = await saveReceipt(db, track.code, await f.arrayBuffer(), f.type);
    if (!r.path) return NextResponse.json({ error: r.error || "الصورة ماترفعتش" }, { status: 400 });
    receipt = r.path;
  }
  const { error } = await db.rpc("submit_payment", {
    p_token: token, p_amount: amount, p_method: method, p_reference: reference || null, p_receipt: receipt, p_source: "customer",
  });
  if (error) {
    if (receipt) await db.storage.from("payment-receipts").remove([receipt]);
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
