import { tr } from "@/lib/i18n";

export type PaperKind = "license" | "syndicate_card" | "qualification";
/** The papers that prove a nurse is licensed, as the family reads them (license_paper in migration 086) */
export const PAPERS: Record<PaperKind, string> = { license: "ترخيص مزاولة المهنة", syndicate_card: "كارنيه النقابة", qualification: "المؤهل الدراسي" };

/** A provider as families see them (provider_card in migration 078) */
export type Provider = {
  id: string; name: string; gender: string | null; category: string; avatar: string | null;
  rating: number | null; ratings: number | null; visits: number; years: number | null; review: string | null;
  papers?: PaperKind[];
  online?: boolean; near?: boolean; days?: number;
};
/** The same person on the tracking page, with where the request stands with them */
export type SeenProvider = Provider & { state: "asked" | "declined" | "accepted" | "confirmed"; chosen?: boolean; only?: boolean; until?: string | null };

export const isFemale = (p: { gender: string | null }) => p.gender === "female";

export function roleText(p: { gender: string | null; category: string }) {
  const f = isFemale(p);
  return p.category === "aide" ? tr(f ? "مساعدة تمريض" : "مساعد تمريض") : p.category === "specialist" ? tr(f ? "أخصائية تمريض" : "أخصائي تمريض") : tr(f ? "فنية تمريض" : "فني تمريض");
}
export const yearsText = (n: number) => tr(n === 0 ? "أقل من سنة خبرة" : n === 1 ? "سنة خبرة" : n === 2 ? "سنتين خبرة" : n <= 10 ? "{n} سنين خبرة" : "{n} سنة خبرة", { n });
export const visitsText = (n: number) => tr(n === 1 ? "زيارة واحدة معانا" : n === 2 ? "زيارتين معانا" : n <= 10 ? "{n} زيارات معانا" : "{n} زيارة معانا", { n });
