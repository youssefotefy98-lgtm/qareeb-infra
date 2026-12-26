import { BRAND } from "./site.ts";

/**
 * Arabic and English. The Arabic text written in the code is the key: t("اطلب ممرض") shows it as it is in Arabic and
 * looks it up in lib/en/* in English. A text with no English entry stays in Arabic, never blank.
 *
 * - In a client component: const { t, lang } = useT()          (components/I18n)
 * - In a server component: const { t, lang } = await getT()    (lib/i18n-server)
 * - Outside components, in code that only runs in the browser (errors, handlers): tr("...")
 *
 * {name} is a placeholder: t("الخطوة {step} من 5", { step }). An English entry may be "one || many", picked by the first number.
 * The same Arabic word with two meanings: t("النوع##type") shows "النوع" and has its own English entry.
 * {brand} is the company name in either language, so a new name is changed in lib/site only.
 */
export type Lang = "ar" | "en";
export type Dict = Record<string, string>;
export type Vars = Record<string, unknown>;
export const LANG_COOKIE = "lang";
export const asLang = (v: string | null | undefined): Lang => (v === "en" ? "en" : "ar");
export const dirOf = (lang: Lang) => (lang === "en" ? "ltr" : "rtl");
export const brandOf = (lang: Lang) => BRAND[lang];
/** for toLocaleDateString and friends: Latin digits in both languages */
export const localeOf = (lang: Lang) => (lang === "en" ? "en-GB" : "ar-EG-u-nu-latn");

export function translate(lang: Lang, dict: Dict, text: string | null | undefined, vars?: Vars): string {
  if (!text) return "";   // a label that is not in its list
  let out = text;
  if (lang === "en") {
    if (/^\d{1,2}:\d\d [صم]$/.test(text)) return text.replace(/^0/, "").replace("ص", "am").replace("م", "pm");   // a time written by the database
    const found = dict[text] ?? dict[text.trim()] ?? dict[text.replaceAll(BRAND.ar, "{brand}")];
    if (found !== undefined) {
      const forms = found.split(" || ");
      const n = forms.length > 1 && vars ? Object.values(vars).map(Number).find((x) => !Number.isNaN(x)) : undefined;
      out = forms.length > 1 && n !== 1 ? forms[1] : forms[0];
    }
  }
  return out.replace(/##\w+$/, "").replace(/\{(\w+)\}/g, (all, k, at) => {
    if (k === "brand") return brandOf(lang);
    if (!vars || !(k in vars)) return all;
    const v = vars[k];
    const s = v === null || v === undefined || typeof v === "boolean" ? "" : String(v);
    if (lang === "ar") return s;
    // "Today" starts a line, "your visit is today" does not. An Arabic name keeps its own direction inside an English sentence.
    if (at > 0 && /^(Today|Tomorrow|Yesterday|Now)\b/.test(s)) return s[0].toLowerCase() + s.slice(1);
    return /[\u0600-\u06ff]/.test(s) ? `\u2068${s}\u2069` : s;
  });
}

/** A message from the database with a number or name already inside it: "المبلغ أكبر من المطلوب (300 ج)" matches "المبلغ أكبر من المطلوب ({1} ج)" */
export function translateMessage(lang: Lang, dict: Dict, text: string): string {
  if (lang === "ar" || dict[text]) return translate(lang, dict, text);
  for (const key of Object.keys(dict)) {
    if (!key.includes("{1}")) continue;
    const m = text.match(new RegExp(`^${key.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\d\}/g, "(.+)")}$`));
    if (m) return translate(lang, dict, key, Object.fromEntries(m.slice(1).map((v, i) => [i + 1, translate(lang, dict, v)])));
  }
  return translate(lang, dict, text);
}

/** Every text inside a list or object, translated. Functions and numbers pass through. */
export function translateAll<T>(value: T, t: (s: string) => string): T {
  if (typeof value === "string") return t(value) as T;
  if (Array.isArray(value)) return value.map((v) => translateAll(v, t)) as T;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, translateAll(v, t)])) as T;
  }
  return value;
}

// One page load is always one language, so the browser keeps it here for code that runs outside components.
// The server serves many people at once and never writes to it.
const page: { lang: Lang; dict: Dict } = { lang: "ar", dict: {} };
export function setPage(lang: Lang, dict: Dict) {
  if (typeof window !== "undefined") { page.lang = lang; page.dict = dict; }
}
export const pageLang = () => page.lang;
export const trMessage = (text: string) => translateMessage(page.lang, page.dict, text);
export const tr = (text: string | null | undefined, vars?: Vars) => translate(page.lang, page.dict, text, vars);

/** For messages sent to a person on WhatsApp: they stay in Arabic whatever language the sender is reading in */
export const inArabic = (text: string, vars?: Vars) => translate("ar", {}, text, vars);

/** Public pages have an English address of their own, /en/..., so search engines can show them. The rest remember the choice in a cookie. */
const PUBLIC = ["services", "areas", "guides", "packages", "abroad", "after-hospital", "standards", "privacy", "terms", "book", "join"];
export function hasEnglishAddress(path: string) {
  if (path === "/") return true;
  const [first, ...rest] = path.split("/").filter(Boolean);
  return PUBLIC.includes(first) && !(first === "join" && rest.length);   // /join/<key> is one applicant's own page
}
/** "/packages?x=1#y" -> "/en/packages?x=1#y" in English */
export function langHref(href: string, lang: Lang) {
  if (lang !== "en" || !href.startsWith("/") || href.startsWith("//")) return href;
  const [, path, rest] = href.match(/^([^?#]*)(.*)$/)!;
  return hasEnglishAddress(path || "/") ? `/en${path === "/" ? "" : path}${rest}` : href;
}
export const withoutLang = (path: string) => (path === "/en" ? "/" : path.startsWith("/en/") ? path.slice(3) : path);
