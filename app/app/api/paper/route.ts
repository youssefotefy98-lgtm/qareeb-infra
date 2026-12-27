import { supabaseAdmin } from "@/lib/supabase/admin";
import { getT } from "@/lib/i18n-server";

const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

/** GET ?t=<tracking token>&d=<paper> — the covered copy of a provider's paper. The database decides if this link may open it. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams, token = q.get("t") || "", doc = q.get("d") || "";
  const no = async (status: number) => new Response((await getT()).t("الورقة دي مش متاحة دلوقتي. ارجع لصفحة المتابعة وجرّب تاني."),
    { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  if (!UUID.test(token) || !UUID.test(doc)) return no(404);
  const db = supabaseAdmin();
  const { data: path } = await db.rpc("paper_file", { p_token: token, p_doc: doc });
  if (!path) return no(404);
  const { data: file, error } = await db.storage.from("nurse-shown").download(path as string);
  if (error || !file) { console.error("paper not opened", error?.message); return no(502); }
  return new Response(await file.arrayBuffer(), { headers: {
    "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff" } });
}
