"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { cairoLocalToIso, errorText, money } from "@/lib/format";
import { DISTRICTS } from "@/lib/districts";
import { PKG_GROUPS, cadence, pct, type Pkg } from "@/lib/packages";

type Zone = { id: number; name_ar: string };
type Service = { id: number; name_ar: string; kind: "quick" | "shift_12" | "shift_24"; hours: number };

const GROUPS: { kind: Service["kind"] | "shift"; title: string; sub: string }[] = [
  { kind: "quick", title: "زيارة سريعة", sub: "الممرض بيجيلك، يعمل المطلوب ويمشي" },
  { kind: "shift", title: "مرافقة بالساعات", sub: "ممرض أو مساعد يفضل مع المريض 12 أو 24 ساعة" },
];

function localNowPlus(minutes: number) {
  const d = new Date(Date.now() + minutes * 60000);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const g = (t: string) => parts.find((p) => p.type === t)?.value;
  return `${g("year")}-${g("month")}-${g("day")}T${g("hour")}:${g("minute")}`;
}

export default function BookingFlow() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const params = useSearchParams();
  const [zones, setZones] = useState<Zone[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [prices, setPrices] = useState<Record<number, number>>({});
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [agree, setAgree] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState("");
  function locate() {
    if (!navigator.geolocation) { setLocError("الموبايل ده مش بيدعم تحديد المكان"); return; }
    setLocating(true); setLocError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => { setF((s) => ({ ...s, lat: pos.coords.latitude, lng: pos.coords.longitude })); setLocating(false); },
      () => { setLocError("ماقدرناش نحدد مكانك. اكتب العنوان بالتفصيل وكفاية."); setLocating(false); },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }
  const [f, setF] = useState({
    serviceId: Number(params.get("service")) || 0, zoneId: 0, district: "", address: "", lat: null as number | null, lng: null as number | null, when: "asap" as "asap" | "later", at: localNowPlus(180),
    patientName: "", age: "", gender: "", diagnosis: "", allergies: "",
    name: "", phone: "", note: "", promo: "", ref: (params.get("ref") || "").toUpperCase(),
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));
  const [packages, setPackages] = useState<Pkg[]>([]);
  const [pkgSlug, setPkgSlug] = useState<string>(params.get("package") || "");
  const [mode, setMode] = useState<"single" | "package">(params.get("package") ? "package" : "single");
  const pkg = packages.find((x) => x.slug === pkgSlug) || null;
  useEffect(() => {
    supabase.rpc("public_packages", { p_zone: f.zoneId || null }).then(({ data }: { data: Pkg[] | null }) => {
      const list = (data || []).map((r) => ({ ...r, total: Number(r.total), unit_price: Number(r.unit_price), single_price: Number(r.single_price),
        list_total: Number(r.list_total), saving: Number(r.saving), first_payment: Number(r.first_payment), discount: Number(r.discount) }));
      setPackages(list);
    });
  }, [supabase, f.zoneId]);
  // a package link preselects its service
  useEffect(() => { if (pkg && f.serviceId !== pkg.service_id) setF((s) => ({ ...s, serviceId: pkg.service_id })); }, [pkg, f.serviceId]);

  useEffect(() => {
    supabase.from("zones").select("id, name_ar").eq("active", true).order("id").then(({ data }: { data: Zone[] | null }) => setZones(data || []));
    supabase.from("services").select("id, name_ar, kind, hours").eq("active", true).order("id").then(({ data }: { data: Service[] | null }) => setServices(data || []));
  }, [supabase]);

  // Prices for the chosen area (all areas share prices today, but the quote decides)
  useEffect(() => {
    if (!services.length) return;
    const zone = f.zoneId || zones[0]?.id;
    if (!zone) return;
    Promise.all(services.map((s) =>
      supabase.rpc("public_quote", { p_service: s.id, p_zone: zone, p_urgent: false })
        .then(({ data }: { data: { price: number }[] | null }) => [s.id, Number(data?.[0]?.price ?? 0)] as const),
    )).then((pairs) => setPrices(Object.fromEntries(pairs)));
  }, [supabase, services, zones, f.zoneId]);

  const service = services.find((s) => s.id === f.serviceId);
  const urgent = f.when === "asap" && service?.kind === "quick" && !pkg;
  const [urgentPrice, setUrgentPrice] = useState<number | null>(null);
  useEffect(() => {
    if (!service || !f.zoneId || !urgent) { setUrgentPrice(null); return; }
    supabase.rpc("public_quote", { p_service: service.id, p_zone: f.zoneId, p_urgent: true })
      .then(({ data }: { data: { price: number }[] | null }) => setUrgentPrice(Number(data?.[0]?.price ?? 0)));
  }, [supabase, service, f.zoneId, urgent]);
  const shownPrice = urgent && urgentPrice ? urgentPrice : service ? prices[service.id] : undefined;

  const canNext = useMemo(() => {
    if (step === 1) return mode === "package" ? !!pkg : !!f.serviceId;
    if (step === 2) return !!f.zoneId && f.district.trim().length >= 2 && f.address.trim().length >= 8 && (f.when === "asap" || !!f.at);
    if (step === 3) return f.patientName.trim().length >= 2;
    if (step === 4) return f.name.trim().length >= 2 && /^(\+?20|0)?1[0125][0-9]{8}$/.test(f.phone.replace(/\s/g, ""));
    return true;
  }, [step, f]);

  async function submit() {
    setBusy(true); setError("");
    const at = f.when === "asap" ? new Date(Date.now() + 60 * 60000).toISOString() : cairoLocalToIso(f.at);
    const { data, error } = await supabase.rpc("public_book", {
      p_customer_name: f.name, p_phone: f.phone, p_patient_name: f.patientName,
      p_age: f.age ? Number(f.age) : null, p_gender: f.gender || null, p_address: f.address, p_zone: f.zoneId,
      p_service: f.serviceId, p_scheduled_at: at, p_urgent: urgent,
      p_diagnosis: f.diagnosis || null, p_allergies: f.allergies || null, p_note: f.note || null,
      p_promo: mode === "package" ? null : f.promo || null, p_partner_code: f.ref || null, p_accept_terms: agree,
      p_district: f.district || null, p_lat: f.lat, p_lng: f.lng,
      p_package: mode === "package" && pkg ? pkg.id : null,
    });
    setBusy(false);
    if (error) { setError(errorText(error)); return; }
    router.push(`/t/${data.token}?new=1`);
  }

  return (
    <div className="m-shell" style={{ paddingBottom: 24 }}>
      <header className="m-head">
        <div className="row-between">
          <div>
            <Link href={f.ref ? `/?ref=${encodeURIComponent(f.ref)}` : "/"} style={{ color: "#fff" }}><h1 style={{ fontSize: 24 }}>قريب</h1></Link>
            <div className="sub">رعاية تمريضية في بيتك بمعايير احترافية</div>
          </div>
          <img src="/logo-mark.svg" alt="" width={44} height={44} style={{ background: "#fff", borderRadius: 12, padding: 4 }} />
        </div>

      </header>

      <div className="m-body">
        <div className="steps" aria-label={`الخطوة ${step} من 5`}>{[1, 2, 3, 4, 5].map((i) => <span key={i} className={i <= step ? "on" : ""} />)}</div>
        {error && <div className="alert alert-danger">{error}</div>}

        {step === 1 && (
          <>
            <h2 className="m-title">محتاج إيه؟</h2>
            {packages.length > 0 && (
              <div className="seg" role="tablist">
                <button type="button" role="tab" aria-selected={mode === "single"} className={mode === "single" ? "on" : ""} onClick={() => { setMode("single"); setPkgSlug(""); }}>مرة واحدة</button>
                <button type="button" role="tab" aria-selected={mode === "package"} className={mode === "package" ? "on" : ""} onClick={() => setMode("package")}>
                  باقات بخصم <span className="muted">لحد {pct(Math.max(...packages.map((x) => x.discount)))}</span>
                </button>
              </div>
            )}
            {mode === "single" && GROUPS.map((g) => {
              const list = services.filter((s) => (g.kind === "shift" ? s.kind !== "quick" : s.kind === g.kind));
              if (!list.length) return null;
              return (
                <div key={g.kind} className="stack" style={{ gap: 8 }}>
                  <div><b>{g.title}</b><div className="small muted">{g.sub}</div></div>
                  {list.map((s) => (
                    <button key={s.id} type="button" onClick={() => set("serviceId", s.id)}
                      className={"m-card row-between" + (f.serviceId === s.id ? " picked" : "")}
                      style={{ textAlign: "right", cursor: "pointer", borderColor: f.serviceId === s.id ? "var(--brand)" : undefined, background: f.serviceId === s.id ? "var(--brand-tint)" : undefined }}>
                      <div><b>{s.name_ar}</b>{s.kind !== "quick" && <div className="small muted">{Number(s.hours)} ساعة</div>}</div>
                      <b style={{ color: "var(--brand-deep)" }}>{prices[s.id] ? money(prices[s.id]) : "…"}</b>
                    </button>
                  ))}
                </div>
              );
            })}
            {mode === "single" && service && packages.some((x) => x.service_id === service.id) && (
              <button type="button" className="alert alert-info small" style={{ textAlign: "start", cursor: "pointer", border: 0 }}
                onClick={() => { setMode("package"); setPkgSlug(packages.find((x) => x.service_id === service.id)!.slug); }}>
                💡 محتاج {service.name_ar} كذا يوم؟ فيه باقة بتوفّر لحد {pct(Math.max(...packages.filter((x) => x.service_id === service.id).map((x) => x.discount)))}. اضغط تشوفها.
              </button>
            )}
            {mode === "package" && PKG_GROUPS.map((g) => {
              const list = packages.filter((x) => x.grp === g.key);
              if (!list.length) return null;
              return (
                <div key={g.key} className="stack" style={{ gap: 8 }}>
                  <div><b>{g.title}</b><div className="small muted">{g.sub}</div></div>
                  {list.map((x) => (
                    <button key={x.slug} type="button" onClick={() => setPkgSlug(x.slug)} className={"m-card pk-pick" + (pkgSlug === x.slug ? " on" : "")}>
                      <div className="row-between" style={{ width: "100%" }}>
                        <b>{x.name_ar}</b>
                        <span className="pk-save">-{pct(x.discount)}</span>
                      </div>
                      <div className="row-between small" style={{ width: "100%" }}>
                        <span className="muted">{cadence(x)} · {money(x.unit_price)} {x.kind === "quick" ? "للجلسة" : "لليوم"}</span>
                        <span><b style={{ color: "var(--brand-deep)" }}>{money(x.total)}</b> <s className="muted">{money(x.list_total)}</s></span>
                      </div>
                    </button>
                  ))}
                </div>
              );
            })}
          </>
        )}

        {step === 2 && (
          <>
            <h2 className="m-title">فين وإمتى؟</h2>
            <div className="field"><label>المحافظة</label>
              <div className="grid-3">
                {zones.map((z) => (
                  <button key={z.id} type="button" className={"btn" + (f.zoneId === z.id ? " btn-primary" : "")} onClick={() => set("zoneId", z.id)}>{z.name_ar}</button>
                ))}
              </div></div>
            <div className="field"><label>الحي أو المنطقة</label>
              <input className="input" list="districts" value={f.district} onChange={(e) => set("district", e.target.value)} placeholder="مثلاً: مدينة نصر، المعادي، الدقي" />
              <datalist id="districts">{DISTRICTS.map((d) => <option key={d} value={d} />)}</datalist></div>
            <div className="field"><label>العنوان بالتفصيل</label>
              <textarea className="textarea" value={f.address} onChange={(e) => set("address", e.target.value)} placeholder="الحي، رقم العمارة، الدور، الشقة، علامة مميزة" /></div>
            <button type="button" className={"btn" + (f.lat ? " btn-primary" : "")} disabled={locating} onClick={locate}>
              {f.lat ? "✓ مكانك اتحدد" : locating ? "بيحدد..." : "📍 حدد مكاني على الخريطة (أدق وأسرع)"}
            </button>
            {locError && <div className="small" style={{ color: "var(--danger)" }}>{locError}</div>}
            <div className="field"><label>{pkg && mode === "package" ? "أول يوم في الباقة" : "الميعاد"}</label>
              <div className="grid-2">
                <button type="button" className={"btn" + (f.when === "asap" ? " btn-primary" : "")} onClick={() => set("when", "asap")}>في أقرب وقت</button>
                <button type="button" className={"btn" + (f.when === "later" ? " btn-primary" : "")} onClick={() => set("when", "later")}>أحدد ميعاد</button>
              </div></div>
            {f.when === "later" && (
              <input className="input" type="datetime-local" value={f.at} min={localNowPlus(60)} onChange={(e) => set("at", e.target.value)} />
            )}
            {pkg && mode === "package" && (
              <div className="small muted">الجلسات الباقية بتتحدد تلقائياً {pkg.every_days > 1 ? "يوم بعد يوم" : "كل يوم"} بنفس الساعة. لو حبيت تغيّر يوم كلمنا.</div>
            )}
            {f.when === "asap" && service?.kind === "quick" && !(pkg && mode === "package") && (
              <div className="alert alert-warning small">الطلب العاجل بيتعامل معاه الأول، وسعره بيزيد شوية ({urgentPrice ? money(urgentPrice) : "…"}).</div>
            )}
          </>
        )}

        {step === 3 && (
          <>
            <h2 className="m-title">بيانات المريض</h2>
            <div className="field"><label>اسم المريض</label>
              <input className="input" value={f.patientName} onChange={(e) => set("patientName", e.target.value)} /></div>
            <div className="grid-2">
              <div className="field"><label>السن</label>
                <input className="input" type="number" inputMode="numeric" min={0} max={120} value={f.age} onChange={(e) => set("age", e.target.value)} /></div>
              <div className="field"><label>النوع</label>
                <select className="select" value={f.gender} onChange={(e) => set("gender", e.target.value)}>
                  <option value="">—</option><option value="male">ذكر</option><option value="female">أنثى</option>
                </select></div>
            </div>
            <div className="field"><label>الحالة أو التشخيص (اختياري)</label>
              <input className="input" value={f.diagnosis} onChange={(e) => set("diagnosis", e.target.value)} placeholder="مثلاً: سكر، بعد عملية، جفاف" /></div>
            <div className="field"><label>عنده حساسية من أي دوا؟ (اختياري)</label>
              <input className="input" value={f.allergies} onChange={(e) => set("allergies", e.target.value)} /></div>
          </>
        )}

        {step === 4 && (
          <>
            <h2 className="m-title">نكلمك على إيه؟</h2>
            <div className="field"><label>اسمك</label>
              <input className="input" autoComplete="name" value={f.name} onChange={(e) => set("name", e.target.value)} /></div>
            <div className="field"><label>رقم الموبايل (واتساب)</label>
              <input className="input ltr" style={{ display: "block" }} inputMode="tel" autoComplete="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} placeholder="01xxxxxxxxx" /></div>
            <div className="field"><label>ملاحظة للممرض (اختياري)</label>
              <input className="input" value={f.note} onChange={(e) => set("note", e.target.value)} placeholder="مثلاً: الجرس بايظ، كلمني أول ما توصل" /></div>
            <div className={mode === "package" ? "" : "grid-2"}>
              {mode !== "package" && <div className="field"><label>كود خصم</label>
                <input className="input ltr" style={{ display: "block" }} value={f.promo} onChange={(e) => set("promo", e.target.value.toUpperCase())} /></div>}
              <div className="field"><label>كود الصيدلية / العيادة</label>
                <input className="input ltr" style={{ display: "block" }} value={f.ref} onChange={(e) => set("ref", e.target.value.toUpperCase())} /></div>
            </div>
          </>
        )}

        {step === 5 && service && (
          <>
            <h2 className="m-title">راجع طلبك</h2>
            <div className="m-card">
              <dl className="kv">
                <dt>الخدمة</dt><dd>{mode === "package" && pkg ? pkg.name_ar : service.name_ar}</dd>
                {mode === "package" && pkg && <><dt>الجلسات</dt><dd>{cadence(pkg)}</dd></>}
                <dt>المنطقة</dt><dd>{f.district}، {zones.find((z) => z.id === f.zoneId)?.name_ar}{f.lat ? " 📍" : ""}</dd>
                <dt>العنوان</dt><dd>{f.address}</dd>
                <dt>الميعاد</dt><dd>{f.when === "asap" ? "في أقرب وقت" : new Date(cairoLocalToIso(f.at)).toLocaleString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })}</dd>
                <dt>المريض</dt><dd>{f.patientName}{f.age ? `، ${f.age} سنة` : ""}</dd>
                <dt>الموبايل</dt><dd className="ltr">{f.phone}</dd>
              </dl>
              {mode === "package" && pkg ? (
                <>
                  <div className="price-row" style={{ marginTop: 10 }}><span>السعر من غير باقة</span><s>{money(pkg.list_total)}</s></div>
                  <div className="price-row" style={{ color: "var(--success)" }}><span>خصم الباقة {pct(pkg.discount)}</span><span>-{money(pkg.saving)}</span></div>
                  <div className="price-row total"><span>الباقة كاملة</span><span>{money(pkg.total)}</span></div>
                  <div className="small muted" style={{ marginTop: 6 }}>بتدفع أول أسبوع بس دلوقتي ({money(pkg.first_payment)}) عشان الحجز يتأكد، والباقي أسبوع بأسبوع.</div>
                </>
              ) : (
                <>
                  <div className="price-row total" style={{ marginTop: 10 }}><span>الحساب</span><span>{money(shownPrice)}</span></div>
                  {f.promo && <div className="small muted">خصم الكود بيتحسب بعد ما تأكد</div>}
                  <div className="small muted" style={{ marginTop: 6 }}>الحجز بيتأكد بعربون بالإنستاباي أو المحفظة، وبيظهرلك بعد ما تبعت الطلب.</div>
                </>
              )}
            </div>
            <label className="check" style={{ alignItems: "flex-start", gap: 10 }}>
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ marginTop: 5 }} />
              <span className="small">موافق على <a href="/terms" target="_blank">شروط الخدمة وسياسة الإلغاء</a> و<a href="/privacy" target="_blank">سياسة الخصوصية</a>، وإن أي دوا أو محلول هيكون بروشتة طبيب.</span>
            </label>
          </>
        )}

        <div className="grid-2" style={{ marginTop: 4 }}>
          {step > 1 ? <button type="button" className="btn" onClick={() => setStep(step - 1)}>رجوع</button> : <span />}
          {step < 5
            ? <button type="button" className="btn btn-primary" disabled={!canNext} onClick={() => setStep(step + 1)}>التالي</button>
            : <button type="button" className="btn btn-primary" disabled={busy || !agree} onClick={submit}>{busy ? "بيسجل..." : "أكّد الطلب"}</button>}
        </div>
        <div className="small muted" style={{ textAlign: "center", marginTop: 8 }}>بعد ما تأكد، هنختارلك أقرب ممرض متاح ونبعتلك لينك تتابع منه.</div>
      </div>
    </div>
  );
}
