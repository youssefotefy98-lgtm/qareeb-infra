import "server-only";

/**
 * Public catalogue read on the server (anon key, cached 10 minutes), so the landing and service pages
 * are rendered with real prices in the HTML that Google and AI assistants read.
 * Fails soft: if the database is unreachable (e.g. during the image build) the pages render without prices.
 */
export type PublicService = { id: number; name_ar: string; kind: "quick" | "shift_12" | "shift_24"; hours: number; price: number | null };

const base = () => (process.env.SUPABASE_INTERNAL_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
const headers = () => ({ apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "", Authorization: `Bearer ${process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""}`, "Content-Type": "application/json" });

async function get<T>(path: string, init?: RequestInit): Promise<T | null> {
  try {
    const r = await fetch(`${base()}/rest/v1/${path}`, { ...init, headers: headers(), next: { revalidate: 600 } });
    return r.ok ? ((await r.json()) as T) : null;
  } catch { return null; }
}

export async function publicCatalog(): Promise<{ services: PublicService[]; whatsapp: string | null }> {
  const [services, zones, contact] = await Promise.all([
    get<Omit<PublicService, "price">[]>("services?select=id,name_ar,kind,hours&active=eq.true&order=id"),
    get<{ id: number }[]>("zones?select=id&active=eq.true&order=id&limit=1"),
    get<{ whatsapp: string | null }>("rpc/public_contact", { method: "POST", body: "{}" }),
  ]);
  const zone = zones?.[0]?.id;
  const priced = await Promise.all((services || []).map(async (s) => {
    if (!zone) return { ...s, price: null };
    const q = await get<{ price: number }[]>("rpc/public_quote", { method: "POST", body: JSON.stringify({ p_service: s.id, p_zone: zone, p_urgent: false }) });
    return { ...s, price: q?.[0]?.price != null ? Number(q[0].price) : null };
  }));
  return { services: priced, whatsapp: contact?.whatsapp || null };
}
