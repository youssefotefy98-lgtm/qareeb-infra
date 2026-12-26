import { tr } from "./i18n.ts";

/** What a typed number may be. Wide on purpose: a reading far above normal is accepted, only an impossible one is refused.
 *  The same limits are in supabase/migrations/079_sane_numbers.sql (weight: 075_patient_case.sql); tests/web/numbers.test.mjs fails when the two differ. */
export const LIMITS = {
  sys: [40, 300], dia: [20, 200], pulse: [20, 300], temp: [30, 44], sugar: [10, 1000], spo2: [40, 100],
  age: [0, 120], experience: [0, 45], weight: [1, 350],
} as const;
type Limit = keyof typeof LIMITS;

const VITAL: Record<string, string> = { pulse: "النبض", temp: "الحرارة", sugar: "السكر", spo2: "الأكسجين" };
const span = (k: Limit) => tr("من {a} لـ {b}", { a: LIMITS[k][0], b: LIMITS[k][1] });
const outside = (k: Limit, n: number) => !(n >= LIMITS[k][0] && n <= LIMITS[k][1]);

/** A number typed with Arabic or English digits; null when it is not one */
export function numberFrom(typed: string): number | null {
  const t = typed.trim().replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[٫,،]/g, ".");
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}

/** Why a reading cannot be right, or null when it can. Takes what readVital() returned. */
export function vitalProblem(key: string, value: string | number): string | null {
  if (key === "bp") {
    const [s, d] = String(value).split("/").map(Number);
    if (outside("sys", s) || outside("dia", d)) return tr("الضغط {value} مش ممكن. الرقم الكبير {sys}، والصغير {dia}.", { value, sys: span("sys"), dia: span("dia") });
    return s > d ? null : tr("الضغط {value} مش ممكن. الرقم الكبير بيتكتب الأول، زي 120/80.", { value });
  }
  if (!(key in VITAL) || !outside(key as Limit, Number(value))) return null;
  return tr("{name} {value} مش ممكن. المسموح {span}.", { name: tr(VITAL[key]), value, span: span(key as Limit) });
}

/** Why a typed age, years of experience or weight cannot be saved, or null. Empty is fine: all are optional. */
export function typedProblem(key: "age" | "experience" | "weight", typed: string): string | null {
  if (!typed.trim()) return null;
  const n = numberFrom(typed);
  if (n !== null && (key === "weight" || Number.isInteger(n)) && !outside(key, n)) return null;
  return key === "age" ? tr("السن بيتكتب بالسنين، {span}. لو أقل من سنة اكتب 0.", { span: span(key) })
    : key === "weight" ? tr("الوزن بيتكتب بالكيلو، {span}.", { span: span(key) }) : tr("سنين الخبرة بتتكتب رقم {span}.", { span: span(key) });
}
