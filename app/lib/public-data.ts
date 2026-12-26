import "server-only";
import type { Pkg } from "@/lib/packages";

/**
 * Public catalogue read on the server (anon key, cached 10 minutes) for the landing, service and area pages.
 * No prices: they depend on the case and are given in the chat or by management, never on public pages.
 * Fails soft: if the database is unreachable (e.g. during the image build) the pages render with what they have.
 */
export type PublicService = { id: number; name_ar: string; kind: "quick" | "shift_12" | "shift_24"; hours: number };
/** A package as visitors see it: what it covers and its discount, no amounts */
export type PublicPkg = Pick<Pkg, "id" | "slug" | "name_ar" | "grp" | "service_id" | "service" | "kind" | "hours" | "sessions" | "every_days" | "discount" | "blurb">;
export type Review = { stars: number; comment: string; name: string; area: string | null; service: string; at: string };
export type Stats = { visits: number; rating: number | null; ratings: number; nurses: number };

const base = () => (process.env.SUPABASE_INTERNAL_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
const headers = () => ({ apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "", Authorization: `Bearer ${process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""}`, "Content-Type": "application/json" });

async function get<T>(path: string, init?: RequestInit): Promise<T | null> {
  try {
    const r = await fetch(`${base()}/rest/v1/${path}`, { ...init, headers: headers(), next: { revalidate: 600 } });
    return r.ok ? ((await r.json()) as T) : null;
  } catch { return null; }
}

export async function publicPackages(): Promise<PublicPkg[]> {
  const rows = await get<PublicPkg[]>("rpc/public_package_list", { method: "POST", body: "{}" });
  return (rows || []).map((r) => ({ ...r, discount: Number(r.discount), hours: Number(r.hours) }));
}

export async function publicCatalog(): Promise<{ services: PublicService[]; whatsapp: string | null }> {
  const [services, contact] = await Promise.all([
    get<PublicService[]>("services?select=id,name_ar,kind,hours&active=eq.true&order=id"),
    get<{ whatsapp: string | null }>("rpc/public_contact", { method: "POST", body: "{}" }),
  ]);
  return { services: services || [], whatsapp: contact?.whatsapp || null };
}

/** Do clients pay by card now, or still by transfer? */
export async function publicCardOn(): Promise<boolean> {
  return !!(await get<{ card?: boolean }>("rpc/public_contact", { method: "POST", body: "{}" }))?.card;
}

/** Reviews management published, and the real counters (shown only once they are worth showing) */
export async function publicProof(): Promise<{ reviews: Review[]; stats: Stats | null }> {
  const [reviews, stats] = await Promise.all([
    get<Review[]>("rpc/public_reviews", { method: "POST", body: JSON.stringify({ p_limit: 9 }) }),
    get<Stats>("rpc/public_stats", { method: "POST", body: "{}" }),
  ]);
  return { reviews: reviews || [], stats: stats || null };
}
