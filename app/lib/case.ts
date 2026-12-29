import { numberFrom, typedProblem } from "@/lib/numbers";

/** The patient's file: medical history, mobility and weight, reports, and what the family would like in the provider */
export type Health = {
  conditions: string[]; history: string; surgeries: boolean | null; surgeriesNote: string; mobility: string; weight: string;
};
export type Wishes = { gender?: "male" | "female"; traits?: string[]; note?: string };
/** What the family's link returns; the files themselves never come back through it */
export type CaseData = {
  open: boolean; shift: boolean; conditions: string[]; history: string | null; surgeries: boolean | null; surgeries_note: string | null;
  confirmed?: boolean; prices?: boolean; mobility: string | null; weight_kg: number | null; wishes: Wishes; reports: number; id_wanted: boolean; id_state: "missing" | "sent" | "checked";
};

export const CONDITIONS: Record<string, string> = {
  diabetes: "سكر", pressure: "ضغط", heart: "قلب", stroke: "جلطة", kidney: "كلى", chest: "صدر وتنفس", cancer: "أورام", dementia: "زهايمر أو خرف",
};
export const MOBILITY: Record<string, string> = {
  walks: "بيمشي لوحده", help: "بيمشي بمساعدة", wheelchair: "على كرسي متحرك", bed: "ملازم السرير",
};
export const GENDER_WISH: Record<string, string> = { female: "ممرضة##wish", male: "ممرض##wish" };
export const TRAITS: Record<string, string> = {
  experienced: "خبرة في حالة زي دي", elderly: "متعود على كبار السن", patient: "صبور", calm: "هادي", talkative: "بيحب يتكلم ويسلّي",
  lifting: "يقدر يشيل المريض ويحركه", non_smoker: "مش مدخن", english: "بيتكلم إنجليزي",
};
export const labels = (keys: string[] | null | undefined, from: Record<string, string>) => (keys || []).map((k) => from[k]).filter(Boolean);

export const EMPTY_HEALTH: Health = { conditions: [], history: "", surgeries: null, surgeriesNote: "", mobility: "", weight: "" };
export const isShift = (kind?: string | null) => kind === "shift_12" || kind === "shift_24";
/** The questions that must be answered: surgeries always, mobility for shifts */
export const healthReady = (h: Health, shift: boolean) => h.surgeries !== null && (!shift || (!!h.mobility && !typedProblem("weight", h.weight)));

/** What the patient's answers added to the price, by the keys the database sends */
export const EXTRAS: Record<string, string> = {
  help: "بيمشي بمساعدة", wheelchair: "على كرسي متحرك", bed: "ملازم السرير", heavy: "الوزن ومحتاج حد يحركه", dementia: "زهايمر أو خرف",
};

export const toCase = (h: Health, wishes: Wishes, shift: boolean, confirmed: boolean) => ({
  confirmed,
  conditions: h.conditions, history: h.history, surgeries: h.surgeries, surgeries_note: h.surgeriesNote,
  ...(shift ? { mobility: h.mobility, weight_kg: numberFrom(h.weight) } : {}), wishes,
});
export const fromCase = (c: CaseData): Health => ({
  conditions: c.conditions, history: c.history || "", surgeries: c.surgeries, surgeriesNote: c.surgeries_note || "",
  mobility: c.mobility || "", weight: c.weight_kg ? String(c.weight_kg) : "",
});

export const FILE_TYPES = "image/jpeg,image/png,image/webp,image/heic,application/pdf";
export const MAX_REPORTS = 5;

/** Phone photos are often larger than we accept: make them smaller here, still readable */
async function lighter(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/") || file.size < 1.5 * 1024 * 1024) return file;
  try {
    const img = await createImageBitmap(file);
    const k = Math.min(1, 2400 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    const small = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.85));
    return small && small.size < file.size ? small : file;
  } catch { return file; }       // a type this browser cannot open: send it as it is
}

/** Sends one file for the request behind this link; returns the error to show, or null */
export async function sendCaseFile(token: string, kind: "report" | "id", file: File, consent = false): Promise<string | null> {
  const fd = new FormData();
  fd.set("token", token); fd.set("kind", kind); fd.set("consent", consent ? "1" : ""); fd.set("file", await lighter(file), "file");
  try {
    const r = await fetch("/api/case", { method: "POST", body: fd });
    if (r.ok) return null;
    return (await r.json().catch(() => null))?.error || "الملف ماترفعش، جرّب تاني";
  } catch { return "مفيش اتصال بالسيرفر، اتأكد من النت وجرّب تاني"; }
}
