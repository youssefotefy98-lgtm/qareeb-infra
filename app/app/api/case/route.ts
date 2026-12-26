import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { saveReceipt, RECEIPT_MAX } from "@/lib/receipts";
import { errorText } from "@/lib/format";
import { MAX_REPORTS, type CaseData } from "@/lib/case";

const no = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** POST multipart: token, kind (report | id), consent, file — a medical report or the customer's ID, from the tracking link */
export async function POST(req: Request) {
  const fd = await req.formData().catch(() => null);
  if (!fd) return no("بيانات ناقصة");
  const token = String(fd.get("token") || ""), kind = String(fd.get("kind") || ""), consent = fd.get("consent") === "1";
  if (!/^[0-9a-f-]{36}$/i.test(token)) return no("اللينك مش صحيح");
  if (kind !== "report" && kind !== "id") return no("نوع الملف مش معروف");
  const file = fd.get("file");
  if (!file || typeof file !== "object" || !("arrayBuffer" in file) || !file.size) return no("اختار الملف الأول");
  if (file.size > RECEIPT_MAX) return no("الملف كبير، ابعت ملف أصغر من 6 ميجا");

  // refuse before storing anything; the database checks again when it records the file
  const db = supabaseAdmin();
  const { data } = await db.rpc("public_case", { p_token: token });
  const c = data as CaseData | null;
  if (!c) return no("الطلب مش موجود", 404);
  if (!c.open) return no("الطلب ده اتقفل، ومش بيتعدّل");
  if (kind === "id" && (!consent || !c.id_wanted || c.id_state === "checked")) return no(!consent ? "محتاجين موافقتك على حفظ صورة البطاقة" : "مش محتاجين صورة البطاقة دلوقتي");
  if (kind === "report" && c.reports >= MAX_REPORTS) return no("وصلنا 5 ملفات، وده الحد الأقصى. لو فيه حاجة تانية ابعتها على واتساب");

  const bucket = kind === "id" ? "customer-ids" : "case-files";
  const saved = await saveReceipt(db, crypto.randomUUID(), await file.arrayBuffer(), file.type, bucket);
  if (!saved.path) return no(saved.error || "الملف ماترفعش، جرّب تاني");
  const { data: old, error } = await db.rpc("case_add_file", { p_token: token, p_kind: kind, p_path: saved.path, p_consent: consent });
  const remove = error ? saved.path : (old as string | null);       // refused after all, or replaced by this one
  if (remove) {
    const { error: e } = await db.storage.from(bucket).remove([remove]);
    if (e) console.error("case file left behind", bucket, e.message);
  }
  return error ? no(errorText(error)) : NextResponse.json({ ok: true });
}
