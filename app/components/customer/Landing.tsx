"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { money, waLink } from "@/lib/format";

type Service = { id: number; name_ar: string; kind: "quick" | "shift_12" | "shift_24"; hours: number };
type Zone = { id: number; name_ar: string };

const TRUST = [
  { t: "ممرضين مرخصين", d: "كل ممرض معاه ترخيص مزاولة وكارنيه نقابة، ومحدش بيشتغل معانا قبل ما ورقه يتراجع." },
  { t: "قريبين منك", d: "بنختار أقرب ممرض متاح لعنوانك، فبيوصل أسرع." },
  { t: "تتابعه لحد بابك", d: "لينك واحد تعرف منه مين جاي، وإمتى اتحرك، وإمتى وصل." },
  { t: "الدفع بعد الزيارة", d: "كاش أو إنستاباي بعد ما الزيارة تخلص، والسعر معروف من الأول." },
];
const STEPS = [
  { t: "اختار الخدمة والميعاد", d: "من الموبايل في دقيقتين، من غير تسجيل حساب." },
  { t: "بنختارلك الممرض", d: "بنأكد مع أقرب ممرض متاح ونبعتلك لينك المتابعة." },
  { t: "الممرض يوصلك", d: "تتابع وصوله من اللينك، وبعد الزيارة تقيّم الخدمة." },
];
const FAQ = [
  { q: "الممرضين مرخصين؟", a: "أيوه. كل ممرض معاه ترخيص مزاولة المهنة وكارنيه النقابة، والإدارة بتراجعهم وبتعمل له انترفيو واختبار عملي قبل أول زيارة." },
  { q: "ينفع تدّوا حقن أو محاليل من غير روشتة؟", a: "لأ. أي دوا أو محلول لازم يكون بروشتة طبيب، فجهّزها قبل ما الممرض يوصل." },
  { q: "بتتعاملوا مع أي حالة؟", a: "بنقدّم الخدمات اللي ينفع تتعمل في البيت بأمان. لو الحالة محتاجة مستشفى هنقولك بصراحة. وفي الطوارئ كلم الإسعاف 123 فوراً." },
  { q: "ينفع أطلب ممرضة ست؟", a: "أيوه، اكتب ده في الملاحظة وإنت بتطلب، وهنراعيه على قد المتاح." },
  { q: "الدفع إزاي؟", a: "بعد الزيارة، كاش للممرض أو إنستاباي. السعر اللي بيظهر لك وإنت بتطلب هو اللي هتدفعه." },
];

export default function Landing() {
  const supabase = supabaseBrowser();
  const params = useSearchParams();
  const ref = params.get("ref");
  const book = (extra = "") => `/book${ref || extra ? "?" : ""}${[ref ? `ref=${encodeURIComponent(ref)}` : "", extra].filter(Boolean).join("&")}`;
  const [services, setServices] = useState<Service[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [prices, setPrices] = useState<Record<number, number>>({});
  const [wa, setWa] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(0);

  useEffect(() => {
    supabase.from("services").select("id, name_ar, kind, hours").eq("active", true).order("id")
      .then(({ data }: { data: Service[] | null }) => setServices(data || []));
    supabase.from("zones").select("id, name_ar").eq("active", true).order("id")
      .then(({ data }: { data: Zone[] | null }) => setZones(data || []));
    supabase.rpc("public_contact").then(({ data }: { data: { whatsapp: string | null } | null }) => setWa(data?.whatsapp || null));
  }, [supabase]);

  useEffect(() => {
    if (!services.length || !zones.length) return;
    Promise.all(services.map((s) =>
      supabase.rpc("public_quote", { p_service: s.id, p_zone: zones[0].id, p_urgent: false })
        .then(({ data }: { data: { price: number }[] | null }) => [s.id, Number(data?.[0]?.price ?? 0)] as const),
    )).then((pairs) => setPrices(Object.fromEntries(pairs)));
  }, [supabase, services, zones]);

  const quick = services.filter((s) => s.kind === "quick");
  const shifts = services.filter((s) => s.kind !== "quick");
  const waHref = waLink(wa, "السلام عليكم، عايز أستفسر عن خدمة تمريض في البيت");

  return (
    <div className="lp">
      <header className="lp-hero">
        <div className="lp-wrap">
          <nav className="lp-nav">
            <div className="row" style={{ gap: 10 }}>
              <img src="/logo-mark.svg" alt="" width={40} height={40} className="lp-logo" />
              <b style={{ fontSize: 22 }}>قريب</b>
            </div>
            {waHref && <a className="btn btn-sm lp-ghost" href={waHref} target="_blank" rel="noreferrer">واتساب</a>}
          </nav>
          <h1>ممرض لحد بيتك<br />في {zones.length ? zones.map((z) => z.name_ar).join(" و") : "بدر والشروق ومدينتي"}</h1>
          <p className="lp-lead">ممرضين مرخصين من النقابة، قريبين منك، بييجوا في ميعادهم. والحساب بعد الزيارة.</p>
          <div className="lp-cta">
            <Link href={book()} className="btn btn-primary lp-big">اطلب ممرض دلوقتي</Link>
            {waHref && <a href={waHref} target="_blank" rel="noreferrer" className="btn lp-big lp-ghost">اسأل على واتساب</a>}
          </div>
          {quick.length > 0 && prices[quick[0].id] > 0 && (
            <div className="lp-hint">الزيارة السريعة تبدأ من {money(Math.min(...quick.map((s) => prices[s.id] || Infinity)))}</div>
          )}
        </div>
      </header>

      <section className="lp-wrap lp-section">
        <div className="lp-grid4">
          {TRUST.map((x) => (
            <div key={x.t} className="lp-card"><b>{x.t}</b><p>{x.d}</p></div>
          ))}
        </div>
      </section>

      <section className="lp-wrap lp-section">
        <h2>الخدمات والأسعار</h2>
        <p className="muted">السعر ثابت ومعروف قبل ما تأكد الطلب.</p>
        <div className="lp-cols">
          <div>
            <h3>زيارة سريعة</h3>
            {quick.map((s) => (
              <Link key={s.id} href={book(`service=${s.id}`)} className="lp-row">
                <span>{s.name_ar}</span><b>{prices[s.id] ? money(prices[s.id]) : "…"}</b>
              </Link>
            ))}
          </div>
          {shifts.length > 0 && (
            <div>
              <h3>مرافقة بالساعات</h3>
              {shifts.map((s) => (
                <Link key={s.id} href={book(`service=${s.id}`)} className="lp-row">
                  <span>{s.name_ar}</span><b>{prices[s.id] ? money(prices[s.id]) : "…"}</b>
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="lp-wrap lp-section">
        <h2>إزاي بنشتغل</h2>
        <ol className="lp-steps">
          {STEPS.map((x, i) => (
            <li key={x.t}><span className="lp-num">{i + 1}</span><div><b>{x.t}</b><p>{x.d}</p></div></li>
          ))}
        </ol>
        <Link href={book()} className="btn btn-primary lp-big" style={{ marginTop: 8 }}>ابدأ الطلب</Link>
      </section>

      <section className="lp-wrap lp-section">
        <h2>أسئلة بتتسأل كتير</h2>
        <div className="lp-faq">
          {FAQ.map((f, i) => (
            <div key={f.q} className={"lp-q" + (open === i ? " open" : "")}>
              <button type="button" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}>
                <span>{f.q}</span><span aria-hidden>{open === i ? "−" : "+"}</span>
              </button>
              {open === i && <p>{f.a}</p>}
            </div>
          ))}
        </div>
      </section>

      <footer className="lp-foot">
        <div className="lp-wrap row-between" style={{ flexWrap: "wrap", gap: 10 }}>
          <span>© قريب {new Date().getFullYear()}</span>
          <div className="row" style={{ gap: 16 }}>
            <Link href="/terms">الشروط</Link>
            <Link href="/privacy">الخصوصية</Link>
            <Link href="/login">دخول فريق قريب</Link>
          </div>
        </div>
      </footer>

      <div className="lp-sticky">
        <Link href={book()} className="btn btn-primary lp-big">اطلب ممرض</Link>
      </div>
    </div>
  );
}
