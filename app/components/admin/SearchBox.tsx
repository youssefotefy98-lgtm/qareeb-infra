"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { STATUS_LABEL, errorText, type RequestStatus } from "@/lib/format";
import { whenText } from "@/lib/admin";
import Icon from "./icons";
import { useT } from "@/components/I18n";

type Found = {
  requests: { id: string; code: number; status: RequestStatus; scheduled_at: string; patient: string | null; customer: string | null; service: string | null }[];
  customers: { id: string; full_name: string; phone: string }[];
  nurses: { id: string; full_name: string; phone: string; status: string }[];
};

/** Find a request, a customer or a nurse from any page (Ctrl+K) */
export default function SearchBox({ onClose }: { onClose: () => void }) {
  const { t: say, all } = useT();
  const supabase = supabaseBrowser();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState("");
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    if (!q.trim()) { setFound(null); return; }
    let live = true;
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc("admin_search", { p_q: q });
      if (!live) return;
      if (error) setError(errorText(error)); else { setFound(data as Found); setError(""); setAt(0); }
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [q, supabase]);

  const hits = useMemo(() => !found ? [] : [
    ...found.requests.map((r) => ({ key: r.id, group: say("الطلبات"), href: `/admin/requests?r=${r.id}`, title: `#${r.code} · ${r.patient || r.customer || ""}`, sub: `${say(r.service) || ""} · ${whenText(r.scheduled_at)}`, tag: all(STATUS_LABEL)[r.status] })),
    ...found.customers.map((c) => ({ key: c.id, group: say("العملاء"), href: `/admin/customers?c=${c.id}`, title: c.full_name, sub: c.phone, tag: "" })),
    ...found.nurses.map((n) => ({ key: n.id, group: say("الممرضين"), href: `/admin/nurses?q=${encodeURIComponent(n.phone)}`, title: n.full_name, sub: n.phone, tag: "" })),
  ], [found]);
  const go = (href: string) => { onClose(); router.push(href); };

  function key(e: React.KeyboardEvent) {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowDown") { e.preventDefault(); setAt((i) => Math.min(i + 1, hits.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setAt((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Enter" && hits[at]) go(hits[at].href);
  }

  return (
    <div className="a-search-back" onClick={onClose}>
      <div className="a-search" role="dialog" aria-modal="true" aria-label={say("بحث")} onClick={(e) => e.stopPropagation()} onKeyDown={key}>
        <div className="a-search-in">
          <Icon name="search" />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder={say("اسم، أو موبايل، أو رقم طلب")} aria-label={say("اسم، أو موبايل، أو رقم طلب")} />
          <button className="a-icon-btn" onClick={onClose} aria-label={say("قفل البحث")}><Icon name="close" /></button>
        </div>
        {error && <div className="alert alert-danger">{error}</div>}
        {found && hits.length === 0 && <div className="a-search-none">{say("مفيش نتيجة لـ «{q}». جرّب جزء من الاسم أو آخر 4 أرقام من الموبايل.", { q })}</div>}
        <div className="a-search-list">
          {hits.map((h, i) => (
            <div key={h.key}>
              {(i === 0 || hits[i - 1].group !== h.group) && <div className="a-search-group">{h.group}</div>}
              <button className={"a-search-hit" + (i === at ? " on" : "")} onMouseEnter={() => setAt(i)} onClick={() => go(h.href)}>
                <span><b>{h.title}</b><span className="small muted"><bdi>{h.sub}</bdi></span></span>
                {h.tag && <span className="chip">{h.tag}</span>}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
