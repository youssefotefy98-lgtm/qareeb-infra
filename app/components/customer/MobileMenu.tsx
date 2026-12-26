"use client";

import { useRef } from "react";
import Icon from "@/components/customer/Icon";
import { useT } from "@/components/I18n";

/** Phone menu: works without JavaScript, and closes after a choice (some links stay on the same page) */
export default function MobileMenu({ links }: { links: { href: string; t: string }[] }) {
  const { t } = useT();
  const box = useRef<HTMLDetailsElement>(null);
  return (
    <details className="st-menu" ref={box}>
      <summary aria-label={t("القايمة")}><Icon name="menu" /></summary>
      <nav aria-label={t("قايمة الموبايل")}>{links.map((n) => <a key={n.href} href={n.href} onClick={() => box.current?.removeAttribute("open")}>{n.t}</a>)}</nav>
    </details>
  );
}
