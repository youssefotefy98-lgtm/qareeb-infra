/** The visit report: shared wording for the nurse, the family and management */
export const CONDITION: Record<string, string> = { stable: "مستقرة", needs_follow_up: "محتاجة متابعة", urgent: "عاجلة" };
export const CONDITION_CHIP: Record<string, string> = { stable: "chip-success", needs_follow_up: "chip-warning", urgent: "chip-danger" };

export type Vitals = Record<string, string | number | null>;
const VITALS: { key: string; label: string; unit: string }[] = [
  { key: "bp", label: "الضغط", unit: "" }, { key: "pulse", label: "النبض", unit: "" }, { key: "temp", label: "الحرارة", unit: "°" },
  { key: "sugar", label: "السكر", unit: "" }, { key: "spo2", label: "الأكسجين", unit: "%" },
];
/** The readings that were taken, in a fixed order */
export const vitalsOf = (v: Vitals | null | undefined) =>
  VITALS.filter((x) => v?.[x.key] !== undefined && v[x.key] !== null && v[x.key] !== "").map((x) => ({ key: x.key, label: x.label, value: `${v![x.key]}${x.unit}` }));

const latin = (v: unknown) => String(v ?? "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).trim();
export const numberOf = (v: unknown) => (/^\d+(\.\d+)?$/.test(latin(v)) ? Number(latin(v)) : null);
/** [130, 80] from "130/80". Nurses also write 13/8. Same rule as readings_out_of_range() in the database. */
export function bpOf(v: Vitals | null | undefined): [number, number] | null {
  const m = latin(v?.bp).match(/^(\d{1,3}(?:\.\d+)?)\s*[/\\-]\s*(\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const k = Number(m[1]) <= 30 ? 10 : 1;
  return [Math.round(Number(m[1]) * k), Math.round(Number(m[2]) * k)];
}
