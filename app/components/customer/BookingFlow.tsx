"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "@/components/LangLink";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { SAID, cameByLink, sendOrigin } from "@/lib/origin";
import { cairoLocalToIso, errorText } from "@/lib/format";
import { clock, dayText } from "@/lib/journey";
import { DISTRICTS, districtInArabic } from "@/lib/districts";
import { PKG_GROUPS, cadence, pct } from "@/lib/packages";
import RefundPolicy from "@/components/customer/RefundPolicy";
import type { PublicPkg } from "@/lib/public-data";
import type { Provider } from "@/lib/providers";
import ProviderPicker from "@/components/customer/ProviderPicker";
import ProviderCard from "@/components/customer/ProviderCard";
import { useT } from "@/components/I18n";
import LangSwitch from "@/components/LangSwitch";
import { localeOf, pageLang } from "@/lib/i18n";
import { CONDITIONS, EMPTY_HEALTH, MOBILITY, healthReady, labels, isShift, sendCaseFile, toCase, type Health, type Wishes } from "@/lib/case";
import { HealthFields, ReportPicker, WishFields } from "./CaseFields";
import { numberFrom, typedProblem } from "@/lib/numbers";
import { LOGO } from "@/lib/site";

type Zone = { id: number; name_ar: string };
type Service = { id: number; name_ar: string; kind: "quick" | "shift_12" | "shift_24"; category: "specialist" | "technician" | "aide"; hours: number; description: string | null };

type Who = "" | "nurse" | "aide";
/** who the family wants; it filters the services, because the service is what decides who can be sent */
const WHO: { key: Exclude<Who, "">; title: string; sub: string }[] = [
  { key: "nurse", title: "ممرض", sub: "حقن ومحاليل، غيار جروح، قسطرة، أو متابعة أجهزة" },
  { key: "aide", title: "مساعد تمريض", sub: "الحمّام والأكل والحركة، أو مرافقة كبير السن" },
];

const GROUPS: { kind: Service["kind"] | "shift"; title: string; sub: string }[] = [
  { kind: "quick", title: "زيارة سريعة", sub: "حد ييجي لك، يعمل المطلوب ويمشي" },
  { kind: "shift", title: "مرافقة بالساعات", sub: "ممرض أو مساعد يفضل مع المريض 12 أو 24 ساعة" },
];

function localNowPlus(minutes: number) {
  const d = new Date(Date.now() + minutes * 60000);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const g = (t: string) => parts.find((p) => p.type === t)?.value;
  return `${g("year")}-${g("month")}-${g("day")}T${g("hour")}:${g("minute")}`;
}

const egyptian = (v: string) => /^(\+?20|0)?1[0125][0-9]{8}$/.test(v.replace(/\s/g, ""));
/** written with its country code, and not an Egyptian number typed short */
const foreign = (v: string) => /^(\+|00)(?!20)[1-9][0-9]{8,14}$/.test(v.replace(/[\s()-]/g, ""));

export default function BookingFlow() {
  const { t: say, all, lang } = useT();
  const supabase = supabaseBrowser();
  const router = useRouter();
  const params = useSearchParams();
  const [zones, setZones] = useState<Zone[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [agree, setAgree] = useState(false);
  const [right, setRight] = useState(false);      // the family checked the patient's details: the price is calculated from them
  const [said, setSaid] = useState("");
  const [askFrom, setAskFrom] = useState(false);
  useEffect(() => setAskFrom(!cameByLink()), []);
  const [pay, setPay] = useState<{ card: boolean } | null>(null);
  useEffect(() => { supabase.rpc("public_contact").then(({ data }: { data: { card: boolean } | null }) => setPay(data)); }, [supabase]);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState("");
  function locate() {
    if (!navigator.geolocation) { setLocError(say("الموبايل ده مش بيدعم تحديد المكان")); return; }
    setLocating(true); setLocError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => { setF((s) => ({ ...s, lat: pos.coords.latitude, lng: pos.coords.longitude })); setLocating(false); },
      () => { setLocError(say("ماقدرناش نحدد مكانك. اكتب العنوان بالتفصيل وكفاية.")); setLocating(false); },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }
  const [f, setF] = useState({
    serviceId: Number(params.get("service")) || 0, zoneId: 0, district: "", address: "", lat: null as number | null, lng: null as number | null, when: "asap" as "asap" | "later", at: localNowPlus(180),
    patientName: "", age: "", gender: "", diagnosis: "", allergies: "",
    name: "", phone: "", abroad: params.get("abroad") === "1", localName: "", localPhone: "", note: "", promo: "", ref: (params.get("ref") || "").toUpperCase(),
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));
  const [health, setHealth] = useState<Health>(EMPTY_HEALTH);
  const [wishes, setWishes] = useState<Wishes>({});
  const [reports, setReports] = useState<File[]>([]);
  const [tab, setTab] = useState<"case" | "wishes">("case");      // the two halves of the patient step
  const [packages, setPackages] = useState<PublicPkg[]>([]);
  const [pkgSlug, setPkgSlug] = useState<string>(params.get("package") || "");
  const [mode, setMode] = useState<"single" | "package">(params.get("package") ? "package" : "single");
  const [who, setWho] = useState<Who>(params.get("who") === "nurse" || params.get("who") === "aide" ? (params.get("who") as Who) : "");
  const fits = (serviceId: number, w: Who) => { const s = services.find((x) => x.id === serviceId); return !w || !s || (s.category === "aide") === (w === "aide"); };
  function pickWho(w: Who) {
    setWho(w);
    // a service or a package the other one does is dropped, so nothing hidden stays chosen
    if (f.serviceId && !fits(f.serviceId, w)) { set("serviceId", 0); setPkgSlug(""); }
  }
  const pkg = packages.find((x) => x.slug === pkgSlug) || null;
  useEffect(() => {
    // no amounts here: the price depends on the case and is sent after management reviews it
    supabase.rpc("public_package_list", { p_zone: f.zoneId || null }).then(({ data }: { data: PublicPkg[] | null }) => {
      setPackages((data || []).map((r) => ({ ...r, discount: Number(r.discount) })));
    });
  }, [supabase, f.zoneId]);
  // a package link preselects its service
  useEffect(() => { if (pkg && f.serviceId !== pkg.service_id) setF((s) => ({ ...s, serviceId: pkg.service_id })); }, [pkg, f.serviceId]);

  useEffect(() => {
    supabase.from("zones").select("id, name_ar").eq("active", true).order("id").then(({ data }: { data: Zone[] | null }) => setZones(data || []));
    supabase.from("services").select("id, name_ar, kind, category, hours, description").eq("active", true).order("id").then(({ data }: { data: Service[] | null }) => setServices(data || []));
  }, [supabase]);

  const service = services.find((s) => s.id === f.serviceId);
  const shift = isShift(service?.kind);
  const urgent = f.when === "asap" && service?.kind === "quick" && !pkg;

  // who is really free at this time: asked again every time the family reaches the step
  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [providerId, setProviderId] = useState<string | null | undefined>(undefined);
  const [onlyThis, setOnlyThis] = useState(false);
  const chosen = providers?.find((p) => p.id === providerId);
  const visitAt = () => (f.when === "asap" ? new Date(Date.now() + 60 * 60000).toISOString() : cairoLocalToIso(f.at));
  const [times, setTimes] = useState<string[]>([]);      // nobody at the family's time: the nearest times with somebody
  const [failed, setFailed] = useState(false);
  const asked = useRef(0);
  async function findProviders(at: string) {
    const me = ++asked.current;
    const p_package = mode === "package" && pkg ? pkg.id : null;
    setProviders(null); setTimes([]); setFailed(false);
    const { data, error } = await supabase.rpc("public_providers", { p_service: f.serviceId, p_zone: f.zoneId, p_at: at, p_package, p_district: f.district || null,
      p_lat: f.abroad ? null : f.lat, p_lng: f.abroad ? null : f.lng });
    if (me !== asked.current) return;
    const list = (data as Provider[]) || [];
    setProviders(list); setFailed(!!error);
    // someone picked before the time or the place changed may not be free any more; with nobody to pick, we look for them
    setProviderId((id) => (!list.length ? null : id && !list.some((p) => p.id === id) ? undefined : id));
    if (error || list.length) return;
    const near = await supabase.rpc("public_next_times", { p_service: f.serviceId, p_zone: f.zoneId, p_at: at, p_package });
    if (me === asked.current) setTimes((near.data as string[]) || []);
  }
  function moveTo(iso: string) {
    setF((s) => ({ ...s, when: "later", at: localNowPlus((new Date(iso).getTime() - Date.now()) / 60000) }));
    setProviderId(undefined);
    findProviders(iso);
  }
  useEffect(() => {
    if (step === 4) findProviders(visitAt());
    return () => { asked.current++; };
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  const canNext = useMemo(() => {
    if (step === 1) return mode === "package" ? !!pkg : !!f.serviceId;
    if (step === 2) return !!f.zoneId && f.district.trim().length >= 2 && f.address.trim().length >= 8 && (f.when === "asap" || !!f.at);
    if (step === 3) return f.patientName.trim().length >= 2 && !typedProblem("age", f.age) && healthReady(health, shift);
    if (step === 4) return !!providers && (!providers.length || providerId !== undefined);
    if (step === 5) return f.name.trim().length >= 2 && (f.abroad ? foreign(f.phone) && f.localName.trim().length >= 2 && egyptian(f.localPhone) : egyptian(f.phone));
    return true;
  }, [step, f, health, shift, providers, providerId]);
  // the patient step has two tabs: the arrows go through both
  const next = () => { if (step === 3 && tab === "case") setTab("wishes"); else setStep(step + 1); window.scrollTo(0, 0); };
  const back = () => { if (step === 3 && tab === "wishes") setTab("case"); else setStep(step - 1); window.scrollTo(0, 0); };

  async function submit() {
    setBusy(true); setError("");
    const at = visitAt();
    const { data, error } = await supabase.rpc("public_book", {
      p_customer_name: f.name, p_phone: f.phone, p_patient_name: f.patientName,
      p_age: numberFrom(f.age), p_gender: f.gender || null, p_address: f.address, p_zone: f.zoneId,
      p_service: f.serviceId, p_scheduled_at: at, p_urgent: urgent,
      p_diagnosis: f.diagnosis || null, p_allergies: f.allergies || null, p_note: f.note || null,
      p_promo: mode === "package" ? null : f.promo || null, p_partner_code: f.ref || null, p_accept_terms: agree,
      p_district: districtInArabic(f.district, say) || null, p_lat: f.abroad ? null : f.lat, p_lng: f.abroad ? null : f.lng,   // abroad: this phone is not at the patient's
      p_package: mode === "package" && pkg ? pkg.id : null,
      ...(f.abroad ? { p_local_name: f.localName, p_local_phone: f.localPhone } : {}),
      ...(chosen ? { p_provider: chosen.id, p_provider_only: onlyThis } : {}),
    });
    if (error) {
      setBusy(false);
      setError(errorText(error));
      if (/مابقاش متاح/.test(error.message || "")) { setProviderId(undefined); setStep(4); }   // taken a moment ago: pick someone else
      return;
    }
    // the request is in: if the file does not follow, the tracking page asks for it again
    await supabase.rpc("public_case_save", { p_token: data.token, p_data: toCase(health, wishes, shift, right) });
    let failed = false;
    if (shift) for (const file of reports) if (await sendCaseFile(data.token, "report", file)) failed = true;
    sendOrigin(data.token, said);
    router.push(`/t/${data.token}?new=1${failed ? "&files=failed" : ""}`);
  }

  return (
    <div className="m-shell" style={{ paddingBottom: 96 }}>
      <header className="m-head">
        <div className="row-between">
          <div>
            <Link href={f.ref ? `/?ref=${encodeURIComponent(f.ref)}` : "/"} style={{ color: "#fff" }}><h1><img src={LOGO[lang].white} alt={say("{brand}")} style={{ height: 46, width: "auto", display: "block", marginBottom: 6 }} /></h1></Link>
            <div className="sub">{say("رعاية تمريضية في بيتك بمعايير احترافية")}</div>
          </div>
          <LangSwitch className="lang-switch on-dark" />
        </div>

      </header>

      <div className="m-body">
        <div className="steps" aria-label={say("الخطوة {step} من 6", { step })}>{[1, 2, 3, 4, 5, 6].map((i) => <span key={i} className={i <= step ? "on" : ""} />)}</div>
        {error && <div className="alert alert-danger">{error}</div>}

        {step === 1 && (
          <>
            <h2 className="m-title">{say("محتاج إيه؟")}</h2>
            <div className="stack" style={{ gap: 8 }}>
              <b id="who">{say("محتاج ممرض ولا مساعد تمريض؟")}</b>
              <div className="who" role="group" aria-labelledby="who">
                {all(WHO).map((w) => (
                  <button key={w.key} type="button" aria-pressed={who === w.key} className={who === w.key ? "on" : ""} onClick={() => pickWho(who === w.key ? "" : w.key)}>
                    <b>{w.title}</b><span>{w.sub}</span>
                  </button>
                ))}
              </div>
              <div className="small muted">{say("مش متأكد؟ اختار الخدمة على طول، ولو محتاجة تتغيّر هنكلمك.")}{" "}<a href={lang === "en" ? "/en/guides/nurse-or-aide" : "/guides/nurse-or-aide"} target="_blank">{say("اعرف الفرق")}</a></div>
            </div>
            {packages.length > 0 && (
              <div className="seg" role="tablist">
                <button type="button" role="tab" aria-selected={mode === "single"} className={mode === "single" ? "on" : ""} onClick={() => { setMode("single"); setPkgSlug(""); }}>{say("مرة واحدة")}</button>
                <button type="button" role="tab" aria-selected={mode === "package"} className={mode === "package" ? "on" : ""} onClick={() => setMode("package")}>
                  {say("باقات بخصم")}{" "}<span className="muted">{say("لحد {x}", { x: pct(Math.max(...packages.map((x) => x.discount))) })}</span>
                </button>
              </div>
            )}
            {mode === "single" && all(GROUPS).map((g) => {
              const list = services.filter((s) => (g.kind === "shift" ? s.kind !== "quick" : s.kind === g.kind) && fits(s.id, who));
              if (!list.length) return null;
              return (
                <div key={g.kind} className="stack" style={{ gap: 8 }}>
                  <div><b>{g.title}</b><div className="small muted">{g.sub}</div></div>
                  {list.map((s) => (
                    <button key={s.id} type="button" onClick={() => set("serviceId", s.id)}
                      className={"m-card row-between" + (f.serviceId === s.id ? " picked" : "")}
                      style={{ textAlign: "start", cursor: "pointer", borderColor: f.serviceId === s.id ? "var(--brand)" : undefined, background: f.serviceId === s.id ? "var(--brand-tint)" : undefined }}>
                      <div><b>{say(s.name_ar)}</b>{s.kind !== "quick" && <span className="small muted">{" "}{say("· {hours} ساعة", { hours: Number(s.hours) })}</span>}
                        {s.description && <div className="small muted" style={{ fontWeight: 400, marginTop: 2, lineHeight: 1.6 }}>{say(s.description)}</div>}</div>
                    </button>
                  ))}
                </div>
              );
            })}
            {mode === "single" && service && packages.some((x) => x.service_id === service.id) && (
              <button type="button" className="alert alert-info small" style={{ textAlign: "start", cursor: "pointer", border: 0 }}
                onClick={() => { setMode("package"); setPkgSlug(packages.find((x) => x.service_id === service.id)!.slug); }}>
                {say("💡 محتاج {name_ar} كذا يوم؟ فيه باقة بتوفّر لحد {x}. اضغط تشوفها.", { name_ar: say(service.name_ar), x: pct(Math.max(...packages.filter((x) => x.service_id === service.id).map((x) => x.discount))) })}
              </button>
            )}
            {mode === "package" && all(PKG_GROUPS).map((g) => {
              const list = packages.filter((x) => x.grp === g.key && fits(x.service_id, who));
              if (!list.length) return null;
              return (
                <div key={g.key} className="stack" style={{ gap: 8 }}>
                  <div><b>{g.title}</b><div className="small muted">{g.sub}</div></div>
                  {list.map((x) => (
                    <button key={x.slug} type="button" onClick={() => setPkgSlug(x.slug)} className={"m-card pk-pick" + (pkgSlug === x.slug ? " on" : "")}>
                      <div className="row-between" style={{ width: "100%" }}>
                        <b>{say(x.name_ar)}</b>
                        <span className="pk-save">-{pct(x.discount)}</span>
                      </div>
                      <div className="small muted" style={{ width: "100%" }}>{say("{x} · خصم {discount} عن الجلسات المنفصلة", { x: cadence(x), discount: pct(x.discount) })}</div>
                    </button>
                  ))}
                </div>
              );
            })}
          </>
        )}

        {step === 2 && (
          <>
            <h2 className="m-title">{say("فين وإمتى؟")}</h2>
            <div className="field"><label>{say("المحافظة")}</label>
              <div className="grid-3">
                {zones.map((z) => (
                  <button key={z.id} type="button" className={"btn" + (f.zoneId === z.id ? " btn-primary" : "")} onClick={() => set("zoneId", z.id)}>{say(z.name_ar)}</button>
                ))}
              </div></div>
            <div className="field"><label>{say("الحي أو المنطقة")}</label>
              <input className="input" list="districts" value={f.district} onChange={(e) => set("district", e.target.value)} placeholder={say("مثلاً: مدينة نصر، المعادي، الدقي")} />
              <datalist id="districts">{DISTRICTS.map((d) => <option key={d} value={say(d)} />)}</datalist></div>
            <div className="field"><label>{say("العنوان بالتفصيل")}</label>
              <textarea className="textarea" value={f.address} onChange={(e) => set("address", e.target.value)} placeholder={say("الحي، رقم العمارة، الدور، الشقة، علامة مميزة")} /></div>
            {!f.abroad && <button type="button" className={"btn" + (f.lat ? " btn-primary" : "")} disabled={locating} onClick={locate}>
              {f.lat ? say("✓ مكانك اتحدد") : locating ? say("بيحدد...") : say("📍 حدد مكاني على الخريطة (أدق وأسرع)")}
            </button>}
            {locError && <div className="small" style={{ color: "var(--danger)" }}>{locError}</div>}
            <div className="field"><label>{pkg && mode === "package" ? say("أول يوم في الباقة") : say("الميعاد")}{f.abroad ? say(" (بتوقيت القاهرة)") : ""}</label>
              <div className="grid-2">
                <button type="button" className={"btn" + (f.when === "asap" ? " btn-primary" : "")} onClick={() => set("when", "asap")}>{say("في أقرب وقت")}</button>
                <button type="button" className={"btn" + (f.when === "later" ? " btn-primary" : "")} onClick={() => set("when", "later")}>{say("أحدد ميعاد")}</button>
              </div></div>
            {f.when === "later" && (
              <input className="input" type="datetime-local" value={f.at} min={localNowPlus(60)} onChange={(e) => set("at", e.target.value)} />
            )}
            {pkg && mode === "package" && (
              <div className="small muted">{say("الجلسات الباقية بتتحدد تلقائياً {x} بنفس الساعة. لو حبيت تغيّر يوم كلمنا.", { x: pkg.every_days > 1 ? say("يوم بعد يوم") : say("كل يوم") })}</div>
            )}
            {f.when === "asap" && service?.kind === "quick" && !(pkg && mode === "package") && (
              <div className="alert alert-warning small">{say("الطلب العاجل بيتعامل معاه الأول، وممكن سعره يزيد شوية.")}</div>
            )}
          </>
        )}

        {step === 3 && (
          <>
            <h2 className="m-title">{say("بيانات المريض")}</h2>
            <div className="seg" role="tablist">
              <button type="button" role="tab" aria-selected={tab === "case"} className={tab === "case" ? "on" : ""} onClick={() => setTab("case")}>{say("حالة المريض")}</button>
              <button type="button" role="tab" aria-selected={tab === "wishes"} className={tab === "wishes" ? "on" : ""} onClick={() => setTab("wishes")}>{say("مواصفات مقدم الخدمة")}</button>
            </div>
            {tab === "wishes" ? <WishFields w={wishes} set={setWishes} /> : <>
            <div className="field"><label>{say("اسم المريض")}</label>
              <input className="input" value={f.patientName} onChange={(e) => set("patientName", e.target.value)} /></div>
            <div className="grid-2">
              <div className="field"><label>{say("السن")}</label>
                <input className="input" inputMode="numeric" aria-invalid={!!typedProblem("age", f.age)} value={f.age} onChange={(e) => set("age", e.target.value)} /></div>
              <div className="field"><label>{say("النوع")}</label>
                <select className="select" value={f.gender} onChange={(e) => set("gender", e.target.value)}>
                  <option value="">—</option><option value="male">{say("ذكر")}</option><option value="female">{say("أنثى")}</option>
                </select></div>
            </div>
            {typedProblem("age", f.age) && <div className="small" role="alert" style={{ color: "var(--danger)" }}>{typedProblem("age", f.age)}</div>}
            <div className="field"><label>{say("حالة المريض باختصار")}</label>
              <textarea className="textarea" value={f.diagnosis} onChange={(e) => set("diagnosis", e.target.value)} placeholder={say("مثلاً: جرح سكر في القدم، بعد عملية قلب، على أكسجين، طريح الفراش")} />
              <div className="small muted">{say("بتساعدنا نختار الممرض المناسب ونحدد السعر صح.")}</div></div>
            <div className="field"><label>{say("عنده حساسية من أي دوا؟ (اختياري)")}</label>
              <input className="input" value={f.allergies} onChange={(e) => set("allergies", e.target.value)} /></div>
            <HealthFields h={health} set={setHealth} shift={shift} />
            {shift && <ReportPicker files={reports} set={setReports} />}
            {health.surgeries === null && <div className="small muted">{say("جاوب على سؤال العمليات الجراحية عشان تكمّل.")}</div>}
            {shift && !health.mobility && <div className="small muted">{say("اختار طبيعة الحركة عشان تكمّل.")}</div>}
            </>}
          </>
        )}

        {step === 4 && (
          <>
            <h2 className="m-title">{say("اختار مين ييجي لك")}</h2>
            {!providers ? <div className="m-card empty" aria-live="polite">{say("بنشوف مين متاح في ميعادك...")}</div> : providers.length ? (
              <>
                <div className="small muted">{say("دول المتاحين في ميعادك، وكلهم راجعنا ورقهم.")}</div>
                <ProviderPicker list={providers} wish={wishes.gender} value={providerId} onPick={setProviderId} only={onlyThis} onOnly={setOnlyThis} sessions={mode === "package" && pkg ? pkg.sessions : 1} />
              </>
            ) : (
              <div className="m-card stack" style={{ gap: 10 }}>
                {failed ? <>
                  <b>{say("ماقدرناش نجيب المتاحين دلوقتي")}</b>
                  <button type="button" className="btn" onClick={() => findProviders(visitAt())}>{say("جرّب تاني")}</button>
                </> : <b>{say("محدش مأكد إنه متاح في الميعاد ده")}</b>}
                {times.length > 0 && <>
                  <div className="small">{say("أقرب مواعيد فيها حد متاح:")}</div>
                  <div className="grid-2">{times.map((x) => <button key={x} type="button" className="btn" onClick={() => moveTo(x)}>{dayText(x)}{" "}{clock(x)}</button>)}</div>
                </>}
                <p className="small muted" style={{ margin: 0 }}>{say("أو كمّل الطلب بميعادك، وإحنا هنكلم المناسبين ونبلغك.")}</p>
              </div>
            )}
          </>
        )}

        {step === 5 && (
          <>
            <h2 className="m-title">{say("نكلمك على إيه؟")}</h2>
            <div className="field"><label>{say("اسمك")}</label>
              <input className="input" autoComplete="name" value={f.name} onChange={(e) => set("name", e.target.value)} /></div>
            <label className="check" style={{ gap: 10 }}><input type="checkbox" checked={f.abroad} onChange={(e) => set("abroad", e.target.checked)} /><span>{say("أنا برّه مصر وبحجز لحد من أهلي")}</span></label>
            <div className="field"><label>{f.abroad ? say("رقم الواتساب بتاعك بكود البلد") : say("رقم الموبايل (واتساب)")}</label>
              <input className="input ltr" style={{ display: "block" }} inputMode="tel" autoComplete="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} placeholder={f.abroad ? "+966 5xxxxxxxx" : "01xxxxxxxxx"} />
              {f.abroad && f.phone.trim() !== "" && !/^\s*(\+|00)/.test(f.phone) && <div className="small muted">{say("ابدأ الرقم بعلامة + وكود البلد، زي ‎+966 أو ‎+971.")}</div>}</div>
            {f.abroad && <div className="grid-2">
              <div className="field"><label>{say("اسم حد في مصر")}</label>
                <input className="input" value={f.localName} onChange={(e) => set("localName", e.target.value)} placeholder={say("أخ، جار...")} /></div>
              <div className="field"><label>{say("رقمه في مصر")}</label>
                <input className="input ltr" style={{ display: "block" }} inputMode="tel" value={f.localPhone} onChange={(e) => set("localPhone", e.target.value)} placeholder="01xxxxxxxxx" /></div>
            </div>}
            {f.abroad && <div className="small muted">{say("هنكلمه يوم الزيارة لو احتجنا حد جنب المريض.")}</div>}
            <div className="field"><label>{say("ملاحظة للممرض (اختياري)")}</label>
              <input className="input" value={f.note} onChange={(e) => set("note", e.target.value)} placeholder={say("مثلاً: الجرس بايظ، كلمني أول ما توصل")} /></div>
            <div className={mode === "package" ? "" : "grid-2"}>
              {mode !== "package" && <div className="field"><label>{say("كود خصم")}</label>
                <input className="input ltr" style={{ display: "block" }} value={f.promo} onChange={(e) => set("promo", e.target.value.toUpperCase())} /></div>}
              <div className="field"><label>{say("كود الصيدلية / العيادة")}</label>
                <input className="input ltr" style={{ display: "block" }} value={f.ref} onChange={(e) => set("ref", e.target.value.toUpperCase())} /></div>
            </div>
            {askFrom && <div className="field"><label htmlFor="from">{say("عرفتنا منين؟ (اختياري)")}</label>
              <select id="from" className="select" value={said} onChange={(e) => setSaid(e.target.value)}>
                <option value="">{say("اختار")}</option>{all(SAID).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select></div>}
          </>
        )}

        {step === 6 && service && (
          <>
            <h2 className="m-title">{say("راجع طلبك")}</h2>
            <div className="m-card">
              <dl className="kv">
                <dt>{say("الخدمة")}</dt><dd>{say(mode === "package" && pkg ? pkg.name_ar : service.name_ar)}</dd>
                {mode === "package" && pkg && <><dt>{say("الجلسات")}</dt><dd>{cadence(pkg)}</dd></>}
                <dt>{say("المنطقة")}</dt><dd>{say("{district}، {name_ar}{x}", { district: f.district, name_ar: say(zones.find((z) => z.id === f.zoneId)?.name_ar || ""), x: f.lat ? " 📍" : "" })}</dd>
                <dt>{say("العنوان")}</dt><dd>{f.address}</dd>
                <dt>{say("الميعاد")}</dt><dd>{f.when === "asap" ? say("في أقرب وقت") : new Date(cairoLocalToIso(f.at)).toLocaleString(localeOf(pageLang()), { timeZone: "Africa/Cairo", weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })}</dd>
                <dt>{say("مقدم الخدمة")}</dt><dd>{chosen ? <ProviderCard p={chosen} /> : say("أنسب المتاحين")}</dd>
                <dt>{say("المريض")}</dt><dd>{f.patientName}{f.age ? say("، {age} سنة", { age: f.age }) : ""}</dd>
                <dt>{say("الموبايل")}</dt><dd className="ltr">{f.phone}</dd>
                {f.abroad && <><dt>{say("في مصر")}</dt><dd>{say("{localName}،", { localName: f.localName })}{" "}<bdi className="ltr">{f.localPhone}</bdi></dd></>}
              </dl>
              <div className="alert alert-info small" style={{ marginTop: 10 }}>
                <b>{say("السعر على حسب حالة المريض.")}</b>{" "}{say("بنحسبه من البيانات اللي كتبتها، وهيظهرلك أول ما تبعت الطلب ويوصلك على واتساب، وقبل أي دفع.{x}{x2}", { x: mode === "package" && pkg ? say(" والباقة عليها خصم {discount} عن الجلسات المنفصلة، وبتدفع أسبوع بأسبوع.", { discount: pct(pkg.discount) }) : pay?.card ? say(" والدفع بالفيزا من لينك المتابعة، بعد ما توافق على السعر.") : "", x2: f.promo && mode !== "package" ? say(" وكود الخصم هيتحسب في السعر النهائي.") : "" })}
              </div>
            </div>
            <div className="m-card">
              <b>{say("بيانات المريض")}</b>
              <dl className="kv" style={{ marginTop: 8 }}>
                {f.diagnosis && <><dt>{say("الحالة")}</dt><dd>{f.diagnosis}</dd></>}
                {health.conditions.length > 0 && <><dt>{say("أمراض مزمنة")}</dt><dd>{labels(health.conditions, all(CONDITIONS)).join(say("، "))}</dd></>}
                {shift && health.mobility && <><dt>{say("الحركة")}</dt><dd>{all(MOBILITY)[health.mobility]}</dd></>}
                {shift && health.weight && <><dt>{say("الوزن")}</dt><dd>{say("{kg} كجم", { kg: numberFrom(health.weight) ?? "" })}</dd></>}
              </dl>
              <button type="button" className="btn btn-sm" onClick={() => { setTab("case"); setStep(3); window.scrollTo(0, 0); }}>{say("عدّل")}</button>
              <label className="check" style={{ alignItems: "flex-start", gap: 10, marginTop: 10, display: "flex" }}>
                <input type="checkbox" checked={right} onChange={(e) => setRight(e.target.checked)} style={{ marginTop: 5 }} />
                <span className="small">{say("راجعت بيانات المريض وهي صحيحة")}</span></label>
            </div>
            <RefundPolicy fee={null} isPackage={mode === "package" && !!pkg} open />
            <label className="check" style={{ alignItems: "flex-start", gap: 10 }}>
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ marginTop: 5 }} />
              <span className="small">{say("موافق على")}{" "}<a href="/terms" target="_blank">{say("شروط الخدمة")}</a>{" "}{say("و")}<a href="/privacy" target="_blank">{say("سياسة الخصوصية")}</a>{say("، وإن أي دوا أو محلول هيكون بروشتة طبيب.")}</span>
            </label>
          </>
        )}

        <div className="grid-2" style={{ marginTop: 4 }}>
          {step > 1 ? <button type="button" className="btn" onClick={back}>{say("رجوع")}</button> : <span />}
          {step < 6
            ? <button type="button" className="btn btn-primary" disabled={!canNext} onClick={next}>{say("التالي")}</button>
            : <button type="button" className="btn btn-primary" disabled={busy || !agree || !right} onClick={submit}>{busy ? say("بيسجل...") : say("ابعت الطلب")}</button>}
        </div>
        <div className="small muted" style={{ textAlign: "center", marginTop: 8 }}>{say("أول ما تبعت الطلب هيظهرلك السعر النهائي، ولينك تتابع منه.")}</div>
      </div>
    </div>
  );
}
