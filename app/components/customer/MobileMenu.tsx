"use client";

import { useRef } from "react";
import Icon from "@/components/customer/Icon";

/** Phone menu: works without JavaScript, and closes after a choice (some links stay on the same page) */
export default function MobileMenu({ links }: { links: { href: string; t: string }[] }) {
  const box = useRef<HTMLDetailsElement>(null);
  return (
    <details className="st-menu" ref={box}>
      <summary aria-label="القايمة"><Icon name="menu" /></summary>
      <nav aria-label="قايمة الموبايل">{links.map((n) => <a key={n.href} href={n.href} onClick={() => box.current?.removeAttribute("open")}>{n.t}</a>)}</nav>
    </details>
  );
}
