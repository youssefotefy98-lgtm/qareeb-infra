import ApplicantJourney from "@/components/customer/ApplicantJourney";
import ChatWidget from "@/components/customer/ChatWidget";
import { BRAND } from "@/lib/site";

export const metadata = { title: `تقديمك في ${BRAND.ar}`, robots: { index: false } };

export default async function ApplicantPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <div className="m-shell" style={{ paddingBottom: 90 }}>
      <header className="m-head"><h1 style={{ fontSize: 22 }}>تقديمك في {BRAND.ar}</h1><div className="sub">خطواتك من التقديم لحد أول طلب</div></header>
      <div className="m-body"><ApplicantJourney token={token} /></div>
      <ChatWidget mode="hiring" />
    </div>
  );
}
