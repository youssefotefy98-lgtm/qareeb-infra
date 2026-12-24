import { Suspense } from "react";
import BookingFlow from "@/components/customer/BookingFlow";
import { pageMeta } from "@/lib/seo";
import ChatWidget from "@/components/customer/ChatWidget";

export const metadata = pageMeta({ title: "اطلب ممرض لحد البيت", path: "/book",
  description: "اطلب ممرض أو مساعد تمريض لحد البيت في القاهرة والجيزة: احكي الحالة في دقيقتين، ومختص يراجعها ويبعتلك السعر قبل أي دفع." });

export default function BookPage() {
  return (
    <Suspense fallback={<div className="m-shell"><header className="m-head"><h1>اطلب ممرض لحد البيت</h1><p className="sub">احكي الحالة في دقيقتين، ومختص يراجعها ويبعتلك السعر قبل أي دفع.</p></header></div>}>
      <BookingFlow />
      <ChatWidget />
    </Suspense>
  );
}
