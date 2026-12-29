"use client";

import ConfirmShifts from "@/components/nurse/ConfirmShifts";
import OpenShifts from "@/components/nurse/OpenShifts";
import ContractBanner from "@/components/nurse/ContractBanner";
import { useCallback, useEffect, useState } from "react";
import Link from "@/components/LangLink";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import { clock, dayText } from "@/lib/journey";
import { OfferCard, WaitingCard, type Offer } from "@/components/nurse/OfferCard";
import NurseDocs from "@/components/nurse/NurseDocs";
import NurseLocation from "@/components/nurse/NurseLocation";
import PushCard from "@/components/nurse/PushCard";
import PulseCard from "@/components/nurse/PulseCard";
import PresenceCard, { ConfirmSchedule, WhyHidden, usePresence } from "@/components/nurse/PresenceCard";
import WeekStrip from "@/components/nurse/WeekStrip";
import InstallApp from "@/components/InstallApp";
import { useT } from "@/components/I18n";
import LangSwitch from "@/components/LangSwitch";

export type Summary = {
  full_name: string; gender: string | null; points: number; rating: number | null;
  cycle_start: string; cycle_end: string; cycle_earnings: number; cycle_visits: number;
};
type NextVisit = { visit_id: string; status: string; service: string; starts_at: string; leave_at: string | null; address: string; district: string | null; problem_kind: string | null };
const MOVING = ["on_the_way", "arrived", "started", "handed_over"];

export default function NurseHome() {
  const { t: say, all } = useT();
  const supabase = supabaseBrowser();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [visits, setVisits] = useState<NextVisit[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "danger" | "success"; text: string } | null>(null);
  const [, tick] = useState(0);

  const { p: presence, reload: reloadPresence } = usePresence();

  const load = useCallback(async () => {
    reloadPresence();
    const [s, o, v] = await Promise.all([supabase.rpc("my_summary"), supabase.rpc("my_offers"), supabase.rpc("my_visits")]);
    if (s.data?.[0]) setSummary(s.data[0]);
    setOffers((o.data as Offer[]) || []);
    setVisits((v.data as NextVisit[]) || []);
  }, [supabase, reloadPresence]);

  useEffect(() => {
    load();
    const ch = supabase.channel("nurse-offers")
      .on("postgres_changes", { event: "*", schema: "public", table: "offers" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "visits" }, () => load())
      .subscribe();
    const poll = setInterval(load, 60000);
    const clock = setInterval(() => tick((t) => t + 1), 15000);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => { supabase.removeChannel(ch); clearInterval(poll); clearInterval(clock); window.removeEventListener("focus", onFocus); };
  }, [supabase, load]);

  const female = summary?.gender === "female";
  const g = (f: string, m: string) => (female ? f : m);

  async function respond(o: Offer, available: boolean, reason?: string) {
    setBusy(o.offer_id); setMsg(null);
    const { error } = await supabase.rpc("respond_offer", { p_offer: o.offer_id, p_available: available, p_reason: reason ?? null });
    setBusy(null);
    if (error) setMsg({ kind: "danger", text: /no longer open/i.test(error.message) ? say("الطلب ده اتقفل أو راح لحد تاني") : errorText(error) });
    else {
      setMsg({ kind: "success", text: available ? say("تمام، اتسجلت موافقتك.") : reason === "day" ? say("تمام، شيلنا {scheduled_at} من إتاحتك.", { scheduled_at: dayText(o.scheduled_at) }) : say("تمام، شكراً إنك رديت.") });
      load();
    }
  }

  const open = offers.filter((o) => o.status === "sent" && (!o.expires_at || new Date(o.expires_at).getTime() > Date.now()));
  const waiting = offers.filter((o) => o.status === "accepted");
  const next = visits.find((v) => MOVING.includes(v.status)) || visits.find((v) => v.problem_kind !== "cannot_go");   // not the one she said she cannot go to

  return (
    <>
      <header className="m-head">
        <div className="row-between">
          <div>
            <div className="sub">{say("أهلاً")}</div>
            <h1>{summary?.full_name || "..."}</h1>
          </div>
          <LangSwitch className="lang-switch on-dark" />
          <img src="/logo-mark.svg" alt="" width={40} height={40} style={{ background: "#fff", borderRadius: 12, padding: 4 }} />
        </div>
        <div className="m-stats">
          <div><b>{money(summary?.cycle_earnings ?? 0)}</b><span>{say("مستحقك")}</span></div>
          <div><b>{summary?.cycle_visits ?? 0}</b><span>{say("زيارة خلصت")}</span></div>
          <div><b>{summary?.points ?? 0}</b><span>{say("نقطة")}</span></div>
        </div>
      </header>

      <div className="m-body">
        {msg && <div className={"alert alert-" + msg.kind}>{msg.text}</div>}

        <ConfirmShifts female={female} onChanged={load} />

        {next && (
          <Link href="/nurse/visits" className="m-card row-between" style={{ color: "inherit", background: "var(--brand-tint)", borderColor: "var(--brand)" }}>
            <div>
              <b>{MOVING.includes(next.status) ? say("عندك زيارة شغالة دلوقتي") : say("زيارتك الجاية: {starts_at} {starts_at2}", { starts_at: dayText(next.starts_at), starts_at2: clock(next.starts_at) })}</b>
              <div className="small">{say(next.service)}{say(next.district) ? ` · ${say(next.district)}` : ""}</div>
              {!MOVING.includes(next.status) && next.leave_at && <div className="small">{say("الأفضل {x} الساعة", { x: g(say("تنزلي"), say("تنزل")) })}{" "}<b>{clock(next.leave_at)}</b></div>}
            </div>
            <span className="btn btn-primary btn-sm">{MOVING.includes(next.status) ? say("كمّل") : say("افتحها")}</span>
          </Link>
        )}

        {open.length > 0 && <h2 className="m-title">{open.length === 1 ? say("طلب جديد ليك") : say("{length} طلبات جديدة ليك", { length: open.length })}</h2>}
        {open.map((o) => <OfferCard key={o.offer_id} o={o} chosen={presence?.chosen_offers.includes(o.offer_id)} female={female} busy={busy === o.offer_id} onReply={(yes, why) => respond(o, yes, why)} />)}

        {waiting.length > 0 && <h2 className="m-title">{say("{x} عليها، ومستنية التأكيد", { x: g(say("وافقتي"), say("وافقت")) })}</h2>}
        {waiting.map((o) => <WaitingCard key={o.offer_id} o={o} female={female} busy={busy === o.offer_id} onWithdraw={() => respond(o, false, "other")} />)}

        {presence && <WhyHidden p={presence} home />}
        {presence && <PresenceCard p={presence} female={female} onDone={reloadPresence} />}
        {presence && <ConfirmSchedule p={presence} female={female} onDone={reloadPresence} />}

        {/* what stops requests from arriving comes before "no requests" */}
        <ContractBanner />
        <NurseDocs compact />
        <NurseLocation compact />
        <PushCard />

        {open.length === 0 && waiting.length === 0 && (
          <div className="m-card empty">
            <b>{say("مفيش طلبات جديدة دلوقتي")}</b>
            <div className="small muted">{say("أول ما ييجي طلب قريب منك في الأيام اللي سجلتها، هيوصلك إشعار ويظهر هنا.")}</div>
          </div>
        )}

        <PulseCard female={female} />
        <OpenShifts female={female} />
        <WeekStrip />
        <InstallApp name={say("{brand} ممرض")} why={say("الطلبات الجديدة توصلك إشعار حتى لو الموبايل مقفول، وتفتح التطبيق بلمسة.")} />
      </div>
    </>
  );
}
