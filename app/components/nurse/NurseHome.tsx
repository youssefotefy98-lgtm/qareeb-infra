"use client";

import { count } from "@/lib/packages";
import OpenShifts from "@/components/nurse/OpenShifts";
import ContractBanner from "@/components/nurse/ContractBanner";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase/client";
import { dateTime, durationText, errorText, minutesLeft, money } from "@/lib/format";
import NurseDocs from "@/components/nurse/NurseDocs";
import NurseLocation from "@/components/nurse/NurseLocation";
import PushCard from "@/components/nurse/PushCard";
import WeekStrip from "@/components/nurse/WeekStrip";
import InstallApp from "@/components/InstallApp";

export type Summary = {
  full_name: string; gender: string | null; points: number; rating: number | null;
  cycle_start: string; cycle_end: string; cycle_earnings: number; cycle_visits: number;
};
type Offer = {
  offer_id: string; status: "sent" | "accepted"; request_code: number; service: string; service_kind: string; hours: number;
  scheduled_at: string; zone: string | null; amount: number; note: string | null; urgent: boolean; sent_at: string; expires_at: string | null;
  sessions?: number; every_days?: number; package?: string | null;
};

export default function NurseHome() {
  const supabase = supabaseBrowser();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [visitCount, setVisitCount] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);
  const [, tick] = useState(0);

  const load = useCallback(async () => {
    const [s, o, v] = await Promise.all([supabase.rpc("my_summary"), supabase.rpc("my_offers"), supabase.rpc("my_visits")]);
    if (s.data?.[0]) setSummary(s.data[0]);
    setOffers((o.data as Offer[]) || []);
    setVisitCount((v.data || []).length);
  }, [supabase]);

  useEffect(() => {
    load();
    const ch = supabase.channel("nurse-offers")
      .on("postgres_changes", { event: "*", schema: "public", table: "offers" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "visits" }, () => load())
      .subscribe();
    const poll = setInterval(load, 60000);
    const clock = setInterval(() => tick((t) => t + 1), 30000);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => { supabase.removeChannel(ch); clearInterval(poll); clearInterval(clock); window.removeEventListener("focus", onFocus); };
  }, [supabase, load]);

  const female = summary?.gender === "female";
  const g = (f: string, m: string) => (female ? f : m);

  async function respond(o: Offer, available: boolean) {
    setBusy(o.offer_id); setMsg(null);
    const { error } = await supabase.rpc("respond_offer", { p_offer: o.offer_id, p_available: available });
    setBusy(null);
    if (error) setMsg({ kind: "danger", text: /no longer open/i.test(error.message) ? "الطلب ده اتقفل أو راح لحد تاني" : errorText(error) });
    else {
      setMsg({ kind: "success", text: available ? "تمام! الإدارة هتأكد عليك، وهيوصلك إشعار بالعنوان." : "تمام، شكراً إنك رديت." });
      load();
    }
  }

  const open = offers.filter((o) => o.status === "sent");
  const waiting = offers.filter((o) => o.status === "accepted");

  return (
    <>
      <header className="m-head">
        <div className="row-between">
          <div>
            <div className="sub">أهلاً</div>
            <h1>{summary?.full_name || "..."}</h1>
          </div>
          <img src="/logo-mark.svg" alt="" width={40} height={40} style={{ background: "#fff", borderRadius: 12, padding: 4 }} />
        </div>
        <div className="m-stats">
          <div><b>{money(summary?.cycle_earnings ?? 0)}</b><span>مستحقك</span></div>
          <div><b>{summary?.cycle_visits ?? 0}</b><span>زيارة خلصت</span></div>
          <div><b>{summary?.points ?? 0}</b><span>نقطة</span></div>
        </div>
      </header>

      <div className="m-body">
        <InstallApp name="قريب ممرض" why="الطلبات الجديدة توصلك إشعار حتى لو الموبايل مقفول، وتفتح التطبيق بلمسة." />
        <ContractBanner />
        <NurseDocs compact />
        <NurseLocation compact />
        <PushCard />
        <WeekStrip />
        {msg && <div className={"alert alert-" + msg.kind}>{msg.text}</div>}

        {visitCount > 0 && (
          <Link href="/nurse/visits" className="m-card row-between" style={{ color: "inherit" }}>
            <div><b>عندك {visitCount} {visitCount === 1 ? "زيارة" : "زيارات"} مؤكدة</b><div className="small muted">افتحها عشان تشوف العنوان وتبدأ</div></div>
            <span className="btn btn-primary btn-sm">زياراتي</span>
          </Link>
        )}

        <h2 className="m-title">طلبات جديدة ليك</h2>
        {open.length === 0 && <div className="m-card empty">مفيش طلبات جديدة دلوقتي. هيوصلك إشعار أول ما يجي طلب.</div>}
        {open.map((o) => {
          const left = minutesLeft(o.expires_at);
          return (
            <div key={o.offer_id} className="m-card">
              <div className="row-between">
                <b>{o.package || o.service} <span className="small muted" style={{ fontWeight: 400 }}>طلب #{o.request_code}</span></b>
                {o.urgent && <span className="chip chip-danger">عاجل</span>}
                {Number(o.sessions) > 1 && <span className="chip chip-brand">📦 {o.service_kind === "quick" ? count(Number(o.sessions), "جلسة", "جلسات") : count(Number(o.sessions), "يوم", "أيام")}</span>}
              </div>
              <dl className="kv" style={{ marginTop: 8 }}>
                <dt>{Number(o.sessions) > 1 ? "أول يوم" : "الميعاد"}</dt><dd>{dateTime(o.scheduled_at)}</dd>
                {Number(o.sessions) > 1 && <><dt>الجدول</dt><dd>{o.sessions} {o.service_kind === "quick" ? "جلسة" : "يوم"}، {Number(o.every_days) > 1 ? "يوم بعد يوم" : "كل يوم"} بنفس الميعاد</dd></>}
                <dt>المنطقة</dt><dd>{o.zone || "—"}</dd>
                {o.hours > 1 && <><dt>المدة</dt><dd>{Number(o.hours)} ساعة</dd></>}
                {o.note && <><dt>ملاحظة</dt><dd>{o.note}</dd></>}
              </dl>
              <div className="row-between" style={{ marginTop: 10 }}>
                <div><span className="small muted">{Number(o.sessions) > 1 ? "مبلغك للباقة كلها" : "مبلغك"}</span><div className="big">{money(o.amount)}</div>
                  {Number(o.sessions) > 1 && <div className="small muted">{money(Number(o.amount) / Number(o.sessions))} لكل {o.service_kind === "quick" ? "جلسة" : "يوم"}، بيتحسب مع كل جلسة تخلص</div>}</div>
                {left !== null && <div className="small">رد خلال <span className="countdown">{durationText(left)}</span></div>}
              </div>
              <div className="small muted" style={{ marginTop: 6 }}>العنوان وبيانات المريض بتوصلك بعد ما الإدارة تأكد عليك.{Number(o.sessions) > 1 ? " لما تقول متاح، إنت ملتزم بالباقة كلها، ولو حصل ظرف في يوم بلّغ الإدارة بدري." : ""}</div>
              <div className="m-actions">
                <button className="btn btn-primary" disabled={busy === o.offer_id} onClick={() => respond(o, true)}>{g("متاحة", "متاح")}، أقدر أروح</button>
                <button className="btn" disabled={busy === o.offer_id} onClick={() => respond(o, false)}>{g("مش متاحة", "مش متاح")}</button>
              </div>
            </div>
          );
        })}

        <OpenShifts female={female} />

        {waiting.length > 0 && (
          <>
            <h2 className="m-title">مستني تأكيد الإدارة</h2>
            {waiting.map((o) => (
              <div key={o.offer_id} className="m-card">
                <div className="row-between"><b>{o.service}</b><span className="chip chip-warning">بانتظار التأكيد</span></div>
                <div className="small muted" style={{ marginTop: 4 }}>{dateTime(o.scheduled_at)} · {o.zone} · {money(o.amount)}</div>
              </div>
            ))}
          </>
        )}
      </div>
    </>
  );
}
