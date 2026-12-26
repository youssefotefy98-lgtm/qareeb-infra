/** What the nurse typed for a reading, as it is stored. null = cannot be read, so the nurse is asked to write it again. */
export function readVital(key: string, typed: string): string | number | null {
  const t = typed.trim()
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[٫,،]/g, ".")
    .replace(/\s+/g, "");
  if (key === "bp") {
    const m = t.match(/^(\d{2,3})[/\\-](\d{2,3})$/);
    return m ? `${m[1]}/${m[2]}` : null;
  }
  const m = t.match(/^(\d{1,3}(?:\.\d{1,2})?)[%٪]?$/);
  return m ? Number(m[1]) : null;
}
