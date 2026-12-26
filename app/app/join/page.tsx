import Link from "next/link";
import { Suspense } from "react";
import ApplyForm from "@/components/customer/ApplyForm";
import ChatWidget from "@/components/customer/ChatWidget";
import { STEPS } from "@/lib/hiring";
import { BRAND, SITE_URL } from "@/lib/site";

export const metadata = {
  title: `وظائف تمريض منزلي ومساعد تمريض في القاهرة والجيزة | اشتغل مع ${BRAND.ar}`,
  description: `قدّم كممرض أو أخصائي تمريض أو مساعد تمريض مع ${BRAND.ar}: شغل بالقطعة في البيوت في القاهرة والجيزة، إنت بتحدد أيامك، وحساب كل أسبوعين. التقديم في دقيقتين والإنترفيو أونلاين.`,
  alternates: { canonical: `${SITE_URL}/join` },
};

export default function JoinPage() {
  const jobLd = {
    "@context": "https://schema.org", "@type": "JobPosting", title: "ممرض/ة ومساعد/ة تمريض منزلي (عمل حر)",
    description: "زيارات تمريض منزلية وشيفتات رعاية في القاهرة والجيزة بنظام العمل الحر. التقديم أونلاين والإنترفيو على جوجل ميت.",
    datePosted: "2026-12-23", employmentType: ["CONTRACTOR", "PART_TIME"],
    hiringOrganization: { "@type": "Organization", name: BRAND.ar, sameAs: SITE_URL },
    jobLocation: [{ "@type": "Place", address: { "@type": "PostalAddress", addressLocality: "القاهرة", addressCountry: "EG" } },
                  { "@type": "Place", address: { "@type": "PostalAddress", addressLocality: "الجيزة", addressCountry: "EG" } }],
  };
  return (
    <div className="m-shell" style={{ paddingBottom: 90 }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jobLd) }} />
      <header className="m-head">
        <div className="row-between">
          <div><Link href="/" style={{ color: "#fff" }}><h1 style={{ fontSize: 24 }}>اشتغل مع {BRAND.ar}</h1></Link><div className="sub">تمريض ورعاية في البيوت · القاهرة والجيزة</div></div>
          <img src="/logo-mark.svg" alt="" width={44} height={44} style={{ background: "#fff", borderRadius: 12, padding: 4 }} />
        </div>
      </header>
      <div className="m-body">
        <div className="m-card">
          <b>من التقديم لأول طلب في 5 خطوات</b>
          <ol className="ob-mini">
            {STEPS.map((x, i) => <li key={x.title}><span className="ob-dot">{i + 1}</span><div><b>{x.title}</b><div className="small muted">{x.what}</div></div></li>)}
          </ol>
          <div className="small muted">بعد التقديم بيبقى معاك لينك خاص بيك، بتشوف منه وصلت لفين والمطلوب منك.</div>
        </div>
        <Suspense><ApplyForm /></Suspense>
      </div>
      <ChatWidget mode="hiring" />
    </div>
  );
}
