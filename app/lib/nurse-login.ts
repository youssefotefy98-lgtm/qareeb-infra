/** Nurses sign in with their mobile number; Supabase Auth needs an email, so we derive one. */
export function normalizePhone(input: string) {
  let d = input.replace(/[^0-9]/g, "");
  if (d.startsWith("0020")) d = d.slice(4);
  else if (d.startsWith("20") && d.length === 12) d = d.slice(2);
  if (d.length === 10 && d.startsWith("1")) d = "0" + d;
  return d;
}

export function isPhone(input: string) {
  return /^0?1[0125][0-9]{8}$/.test(normalizePhone(input));
}

export function phoneToEmail(phone: string) {
  return `n${normalizePhone(phone)}@nurses.qareeb.app`;
}
