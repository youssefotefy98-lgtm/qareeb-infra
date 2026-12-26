import Link from "@/components/LangLink";
import { Suspense } from "react";
import ApplyForm from "@/components/customer/ApplyForm";
import ChatWidget from "@/components/customer/ChatWidget";
import { STEPS } from "@/lib/hiring";
import { SITE_URL } from "@/lib/site";
import { pageMeta } from "@/lib/seo";
import { getT } from "@/lib/i18n-server";

export const generateMetadata = () => pageMeta({ path: "/join",
  title: "وظائف تمريض منزلي ومساعد تمريض في القاهرة والجيزة | اشتغل مع {brand}",
  description: "قدّم كممرض أو أخصائي تمريض أو مساعد تمريض مع {brand}: شغل بالقطعة في البيوت في القاهرة والجيزة، إنت بتحدد أيامك، وحساب كل أسبوعين. التقديم في دقيقتين والإنترفيو أونلاين." });

export default async function JoinPage() {
  const { t, all } = await getT();
  const jobLd = {
    "@context": "https://schema.org", "@type": "JobPosting", title: t("ممرض/ة ومساعد/ة تمريض منزلي (عمل حر)"),
    description: t("زيارات تمريض منزلية وشيفتات رعاية في القاهرة والجيزة بنظام العمل الحر. التقديم أونلاين والإنترفيو على جوجل ميت."),
    datePosted: "2026-12-23", employmentType: ["CONTRACTOR", "PART_TIME"],
    hiringOrganization: { "@type": "Organization", name: t("{brand}"), sameAs: SITE_URL },
    jobLocation: [{ "@type": "Place", address: { "@type": "PostalAddress", addressLocality: t("القاهرة"), addressCountry: "EG" } },
                  { "@type": "Place", address: { "@type": "PostalAddress", addressLocality: t("الجيزة"), addressCountry: "EG" } }],
  };
  return (
    <div className="m-shell" style={{ paddingBottom: 90 }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jobLd) }} />
      <header className="m-head">
        <div className="row-between">
          <div><Link href="/" style={{ color: "#fff" }}><h1 style={{ fontSize: 24 }}>{t("اشتغل مع {brand}")}</h1></Link><div className="sub">{t("تمريض ورعاية في البيوت · القاهرة والجيزة")}</div></div>
          <img src="/logo-mark.svg" alt="" width={44} height={44} style={{ background: "#fff", borderRadius: 12, padding: 4 }} />
        </div>
      </header>
      <div className="m-body">
        <div className="m-card">
          <b>{t("من التقديم لأول طلب في 5 خطوات")}</b>
          <ol className="ob-mini">
            {all(STEPS).map((x, i) => <li key={x.title}><span className="ob-dot">{i + 1}</span><div><b>{x.title}</b><div className="small muted">{x.what}</div></div></li>)}
          </ol>
          <div className="small muted">{t("بعد التقديم بيبقى معاك لينك خاص بيك، بتشوف منه وصلت لفين والمطلوب منك.")}</div>
        </div>
        <Suspense><ApplyForm /></Suspense>
      </div>
      <ChatWidget mode="hiring" />
    </div>
  );
}
