import SiteShell, { Crumbs, CtaBand, Faq } from "@/components/customer/SiteShell";
import Guarantee from "@/components/customer/Guarantee";
import Icon, { type IconName } from "@/components/customer/Icon";
import { WORRIES } from "@/lib/marketing";
import { crumbsLd, faqLd, pageMeta } from "@/lib/seo";
import { BRAND } from "@/lib/site";

export const metadata = pageMeta({ title: "مين بييجي بيتك؟ إزاي بنختار الممرضين", description: "خطوات اختيار الممرضين ومساعدين التمريض: الترخيص والنقابة، والإنترفيو، ومتابعة كل زيارة، وتبديل الممرض لو المريض ماارتاحش.", path: "/standards" });

const STEPS: { icon: IconName; t: string; d: string }[] = [
  { icon: "report", t: "مراجعة الورق", d: "البطاقة للكل. وللممرض ترخيص مزاولة المهنة وكارنيه النقابة. وبنطلب الفيش الجنائي من كل المتقدمين." },
  { icon: "chat", t: "إنترفيو وأورينتيشن قبل الشغل", d: "مقابلة أونلاين مع مسؤول التمريض عن خبرته وطريقة تعامله مع المريض، وبعدها جلسة تعريف بنظام الشغل." },
  { icon: "hands", t: "الشخص المناسب للحالة", d: "بنختار على حسب الخدمة وحالة المريض والمنطقة. الحقن والغيار والقسطرة لممرض، والعناية اليومية لمساعد تمريض." },
  { icon: "pin", t: "متابعة الزيارة", d: "بيسجل إنه اتحرك ووصل وخلص، وإنت بتشوف ده من لينك المتابعة. ومعاه زرار طوارئ بيوصل الإدارة." },
  { icon: "star", t: "تقييمك بعد الزيارة", d: "تقييمك بيوصل الإدارة، والشكوى بنرد عليها خلال 48 ساعة." },
];

export default function Standards() {
  return (
    <SiteShell jsonLd={[faqLd(WORRIES), crumbsLd([{ name: "مين بييجي بيتك", path: "/standards" }])]}>
      <div className="st-top"><div className="lp-wrap"><Crumbs items={[{ t: "مين بييجي بيتك" }]} /><h1>مين بييجي بيتك؟</h1><p className="lp-lead">من حقك تعرف مين داخل على أهلك. دي الخطوات اللي بيعدّي بيها كل ممرض ومساعد تمريض في {BRAND.ar}.</p></div></div>
      <section className="lp-wrap st-sec"><ol className="st-std">{STEPS.map((s) => <li key={s.t}><span className="st-ic"><Icon name={s.icon} /></span><div><h2>{s.t}</h2><p>{s.d}</p></div></li>)}</ol></section>
      <section className="lp-wrap st-sec"><Guarantee /></section>
      <section className="lp-wrap st-sec"><h2>أسئلة العيلة</h2><Faq list={WORRIES} /></section>
      <CtaBand title="عايز تسأل عن حاجة تانية؟" text="اسأل في الشات قبل ما تحجز، من غير أي التزام." />
    </SiteShell>
  );
}
