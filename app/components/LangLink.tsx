"use client";

import Link from "next/link";
import type { ComponentProps } from "react";
import { useT } from "@/components/I18n";
import { langHref } from "@/lib/i18n";

/** next/link that keeps an English visitor on the English addresses */
export default function LangLink({ href, ...rest }: ComponentProps<typeof Link>) {
  const { lang } = useT();
  return <Link href={typeof href === "string" ? langHref(href, lang) : href} {...rest} />;
}
