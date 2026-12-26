import "server-only";
import { headers } from "next/headers";
import { ALL } from "@/lib/en";
import { asLang, translate, translateAll, type Lang, type Vars } from "@/lib/i18n";

/** The language of this request, decided in middleware */
export async function getLang(): Promise<Lang> {
  return asLang((await headers()).get("x-lang"));
}

/** t for one text, all for a whole list or object of texts */
export async function getT() {
  const lang = await getLang();
  const t = (text: string | null | undefined, vars?: Vars) => translate(lang, ALL, text, vars);
  return { lang, t, all: <T,>(value: T): T => translateAll(value, t) };
}
