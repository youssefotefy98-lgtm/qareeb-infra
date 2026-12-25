import { supabaseAdmin } from "@/lib/supabase/admin";
import { publicCatalog } from "@/lib/public-data";
import { waLink } from "@/lib/format";
import { isPreview, withCode } from "@/lib/marketing-links";

export const dynamic = "force-dynamic";

/** A tracked link: counts the click, then opens our page or a WhatsApp chat. An unknown code opens the home page. */
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const visitor = req.method === "GET" && !isPreview(req.headers.get("user-agent") || "");
  let to = "/";
  try {
    const { data } = await supabaseAdmin().rpc("marketing_click", { p_code: code, p_count: visitor });
    const link = data as { code: string; target: string } | null;
    if (link) {
      const wa = link.target === "whatsapp" && visitor ? waLink((await publicCatalog()).whatsapp, withCode("السلام عليكم، عايز أستفسر عن خدمة تمريض في البيت", link.code)) : null;
      to = wa || `${link.target === "whatsapp" ? "/" : link.target}${visitor ? `?s=${link.code}` : ""}`;
    }
  } catch (e) { console.error("go link", e); }   // the visitor still reaches the site
  return new Response(null, { status: 302, headers: { Location: to, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
