"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { setPage, translate, translateAll, type Dict, type Lang, type Vars } from "@/lib/i18n";

const Ctx = createContext<{ lang: Lang; dict: Dict }>({ lang: "ar", dict: {} });

/**
 * Set once in the root layout; the nurse and admin layouts add their own texts on top.
 * inBrowser: those two format dates and money outside components, where the server only knows Arabic, so in English they are drawn in the browser.
 */
export default function I18n({ lang, dict, inBrowser = false, children }: { lang: Lang; dict?: Dict; inBrowser?: boolean; children: React.ReactNode }) {
  const up = useContext(Ctx);
  const value = useMemo(() => ({ lang, dict: { ...up.dict, ...dict } }), [lang, dict, up.dict]);
  setPage(value.lang, value.dict);
  const [ready, setReady] = useState(!inBrowser || lang === "ar");
  useEffect(() => setReady(true), []);
  return <Ctx.Provider value={value}>{ready && children}</Ctx.Provider>;
}

export function useT() {
  const { lang, dict } = useContext(Ctx);
  return useMemo(() => {
    const t = (text: string | null | undefined, vars?: Vars) => translate(lang, dict, text, vars);
    return { lang, t, all: <T,>(value: T): T => translateAll(value, t) };
  }, [lang, dict]);
}
