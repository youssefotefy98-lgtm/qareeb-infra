// Numbers that cannot be true. Usage: node --experimental-strip-types tests/web/numbers.test.mjs
import { readFileSync } from "node:fs";
import { LIMITS, numberFrom, vitalProblem, typedProblem } from "../../app/lib/numbers.ts";
import { readVital } from "../../app/lib/vitals.ts";
let pass = 0; const fails = [];
const ok = (c, name) => (c ? pass++ : fails.push(name));
const vital = (k, typed) => { const v = readVital(k, typed); return v !== null && vitalProblem(k, v) === null; };
// far from normal, but a patient can have it: the nurse must be able to report it
for (const [k, t] of [["bp", "120/80"], ["bp", "230/130"], ["bp", "٢٦٠/١٤٠"], ["bp", "70/40"], ["pulse", "35"], ["pulse", "٢١٠"], ["temp", "٤١٫٥"], ["temp", "33"],
  ["sugar", "٣٢"], ["sugar", "600"], ["sugar", "980"], ["spo2", "٦٥"], ["spo2", "100%"], ["bp", "300/200"], ["bp", "40/20"]]) ok(vital(k, t), `${k} ${t} should be accepted`);
for (const [k, t] of [["bp", "600/300"], ["bp", "٦٠٠/٣٠٠"], ["bp", "301/80"], ["bp", "120/10"], ["bp", "80/120"], ["bp", "13/10"], ["pulse", "800"], ["pulse", "8"], ["temp", "٣٩٠"], ["temp", "3.7"],
  ["temp", "44.5"], ["sugar", "5"], ["sugar", "1400"], ["spo2", "101"], ["spo2", "9"]]) ok(!vital(k, t), `${k} ${t} should be refused`);
for (const t of ["", " ", "0", "82", "٨٢", "120"]) ok(typedProblem("age", t) === null, `age "${t}" should be accepted`);
for (const t of ["555", "٥٥٥", "121", "-5", "7.5", "كبير"]) ok(typedProblem("age", t) !== null, `age "${t}" should be refused`);
ok(typedProblem("experience", "٤٥") === null && typedProblem("experience", "46") !== null, "experience 45 / 46");
ok(numberFrom("٨٢") === 82 && numberFrom("٣٨٫٥") === 38.5 && numberFrom("") === null && numberFrom("abc") === null, "numberFrom");
for (const t of ["75", "٧٢٫٥", "350"]) ok(typedProblem("weight", t) === null, `weight "${t}" should be accepted`);
for (const t of ["0", "٧٥٠", "تقيل"]) ok(typedProblem("weight", t) !== null, `weight "${t}" should be refused`);
// the database holds the same limits
const sql = readFileSync(new URL("../../supabase/migrations/079_sane_numbers.sql", import.meta.url), "utf8");
const kase = readFileSync(new URL("../../supabase/migrations/075_patient_case.sql", import.meta.url), "utf8");
ok(kase.includes(`v_weight not between ${LIMITS.weight.join(" and ")}`), "weight: not the same in the database");
const L = (k) => LIMITS[k].join(", ");
for (const [k, want] of [["sys", `bp[1]::numeric, ${L("sys")})`], ["dia", `bp[2]::numeric, ${L("dia")})`], ["age", `new.age, ${L("age")})`], ["experience", `new.experience_years, ${L("experience")})`]]) ok(sql.includes(want), `${k}: not the same in the database`);
for (const k of ["pulse", "temp", "sugar", "spo2"]) ok(new RegExp(`\\('${k}', '[^']+', ${L(k)}\\)`).test(sql), `${k}: not the same in the database`);
fails.forEach((f) => console.log("FAIL " + f));
console.log(`numbers: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
