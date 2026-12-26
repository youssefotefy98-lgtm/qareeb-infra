import ApplicantJourney from "@/components/customer/ApplicantJourney";
import ChatWidget from "@/components/customer/ChatWidget";
import { getT } from "@/lib/i18n-server";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("تقديمك في {brand}"), robots: { index: false } };
}

export default async function ApplicantPage({ params }: { params: Promise<{ token: string }> }) {
  const { t } = await getT();
  const { token } = await params;
  return (
    <div className="m-shell" style={{ paddingBottom: 90 }}>
      <header className="m-head"><h1 style={{ fontSize: 22 }}>{t("تقديمك في {brand}")}</h1><div className="sub">{t("خطواتك من التقديم لحد أول طلب")}</div></header>
      <div className="m-body"><ApplicantJourney token={token} /></div>
      <ChatWidget mode="hiring" />
    </div>
  );
}
