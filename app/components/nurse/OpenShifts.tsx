"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { dateTime, errorText, money } from "@/lib/format";

type Shift = { visit_id: string; request_code: number; service: string; package: string | null; starts_at: string; ends_at: string;
  zone: string | null; district: string | null; amount: number; session_no: number | null; sessions: number; claimed: string | null };

/** Shifts management opened to the nurses: sign up, management picks one */
export default function OpenShifts({ female }: { female: boolean }) {
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<Shift[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ id: string; kind: "danger" | "success"; text: string } | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase.rpc("my_open_shifts");
    setRows((data as Shift[]) || []);
  }, [supabase]);
  useEffect(() => {
    load();
    const ch = supabase.channel("open-shifts").on("postgres_changes", { event: "*", schema: "public", table: "visits" }, () => load()).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [supabase, load]);

  async function act(s: Shift, claim: boolean) {
    setBusy(s.visit_id); setMsg(null);
    const { error } = await supabase.rpc(claim ? "claim_shift" : "withdraw_claim", { p_visit: s.visit_id });
    setBusy(null);
    if (error) setMsg({ id: s.visit_id, kind: "danger", text: errorText(error) });
    else { setMsg({ id: s.visit_id, kind: "success", text: claim ? "اتسجلت ✓ الإدارة هتأكد عليك، والعنوان وتفاصيل الحالة هيوصلوك بعد التأكيد." : "اتشال تسجيلك." }); load(); }
  }

  if (!rows.length) return null;
  return (
    <>
      <h2 className="m-title">شيفتات متاحة تسجل عليها</h2>
      {rows.map((s) => (
        <div key={s.visit_id} className="m-card open-shift">
          <div className="row-between">
            <b>{s.package || s.service}</b>
            {s.claimed === "pending" ? <span className="chip chip-warning">سجلت، مستني التأكيد</span> : s.claimed === "rejected" ? <span className="chip">اتاخدت</span> : null}
          </div>
          <dl className="kv" style={{ marginTop: 8 }}>
            <dt>الميعاد</dt><dd>{dateTime(s.starts_at)}{Number(s.sessions) > 1 && s.session_no ? ` · جلسة ${s.session_no} من ${s.sessions}` : ""}</dd>
            <dt>المنطقة</dt><dd>{[s.district, s.zone].filter(Boolean).join("، ") || "—"}</dd>
            <dt>مبلغك</dt><dd><b>{money(s.amount)}</b></dd>
          </dl>
          {msg?.id === s.visit_id && <div className={"alert alert-" + msg.kind} style={{ marginTop: 8 }}>{msg.text}</div>}
          {s.claimed === "pending"
            ? <button className="btn btn-block" style={{ marginTop: 8 }} disabled={busy === s.visit_id} onClick={() => act(s, false)}>إلغاء تسجيلي</button>
            : s.claimed !== "rejected" && <button className="btn btn-primary btn-block" style={{ marginTop: 8 }} disabled={busy === s.visit_id} onClick={() => act(s, true)}>🙋 {female ? "أنا متاحة" : "أنا متاح"}، سجّلني</button>}
        </div>
      ))}
    </>
  );
}
