"use client";

import { useT } from "@/components/I18n";
import { LANG_COOKIE, langHref, withoutLang, type Lang } from "@/lib/i18n";

/** Shows the name of the other language, in that language. Reloads the page: text, direction and dates all change together. */
export default function LangSwitch({ className = "lang-switch" }: { className?: string }) {
  const { lang } = useT();
  const other: Lang = lang === "en" ? "ar" : "en";
  function go() {
    document.cookie = `${LANG_COOKIE}=${other}; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
    const here = withoutLang(location.pathname) + location.search;
    location.assign(langHref(here, other));
  }
  return <button type="button" className={className} lang={other} onClick={go}>{other === "en" ? "English" : "العربية"}</button>;
}
