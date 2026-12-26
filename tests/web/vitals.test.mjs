// The readings a nurse types. Usage: node --experimental-strip-types tests/web/vitals.test.mjs
import { readVital } from "../../app/lib/vitals.ts";
let pass = 0; const fails = [];
const eq = (k, typed, want) => { const got = readVital(k, typed); got === want ? pass++ : fails.push(`${k} "${typed}" -> ${got}, expected ${want}`); };
eq("temp", "٣٩", 39); eq("temp", "٣٨٫٥", 38.5); eq("temp", "38,5", 38.5); eq("temp", "37.2", 37.2); eq("pulse", " 80 ", 80);
eq("spo2", "97%", 97); eq("spo2", "٩٧٪", 97); eq("sugar", "٣٢٠", 320);
eq("bp", "120/80", "120/80"); eq("bp", "١٢٠/٨٠", "120/80"); eq("bp", "120 / 80", "120/80"); eq("bp", "120-80", "120/80");
for (const t of ["تمام", "38.5.1", "عالي 39", "1,200", "-"]) eq("temp", t, null);
for (const t of ["120", "عالي", "120/", "1200/80"]) eq("bp", t, null);
fails.forEach((f) => console.log("FAIL " + f));
console.log(`readings: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
