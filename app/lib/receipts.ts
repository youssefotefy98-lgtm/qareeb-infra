import "server-only";
import { randomUUID } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

const TYPES: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "application/pdf": "pdf",
};
export const RECEIPT_MAX = 6 * 1024 * 1024;

// Stores a file in a private bucket (a payment receipt unless told otherwise); returns its path or an Arabic error
export async function saveReceipt(db: SupabaseClient, code: number | string, bytes: ArrayBuffer | Buffer, mime: string,
  bucket: "payment-receipts" | "case-files" | "customer-ids" = "payment-receipts") {
  const ext = TYPES[(mime || "").split(";")[0].trim().toLowerCase()];
  if (!ext) return { error: "ابعت صورة (JPG أو PNG) أو PDF" };
  const size = bytes instanceof Buffer ? bytes.length : bytes.byteLength;
  if (size > RECEIPT_MAX) return { error: "الصورة كبيرة، ابعت صورة أصغر من 6 ميجا" };
  const path = `${code}/${randomUUID()}.${ext}`;
  const { error } = await db.storage.from(bucket).upload(path, bytes, { contentType: mime, upsert: false });
  if (error) { console.error("receipt upload", error); return { error: "الصورة ماترفعتش، جرّب تاني" }; }
  return { path };
}
