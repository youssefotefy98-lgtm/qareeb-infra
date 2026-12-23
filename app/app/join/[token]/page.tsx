import InterviewPicker from "@/components/customer/InterviewPicker";
import ChatWidget from "@/components/customer/ChatWidget";

export const metadata = { title: "تقديمك في قريب", robots: { index: false } };

export default async function ApplicantPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <div className="m-shell" style={{ paddingBottom: 90 }}>
      <header className="m-head"><h1 style={{ fontSize: 22 }}>تقديمك في قريب</h1><div className="sub">الإنترفيو أونلاين على جوجل ميت</div></header>
      <div className="m-body"><InterviewPicker token={token} /></div>
      <ChatWidget mode="hiring" />
    </div>
  );
}
