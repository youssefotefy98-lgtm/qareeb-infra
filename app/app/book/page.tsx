import { Suspense } from "react";
import BookingFlow from "@/components/customer/BookingFlow";
import ChatWidget from "@/components/customer/ChatWidget";

export const metadata = { title: "اطلب ممرض · قريب", description: "اطلب ممرض أو مساعد تمريض لحد البيت في القاهرة والجيزة: احكي الحالة في دقيقتين، ومختص يراجعها ويبعتلك السعر قبل أي دفع." };

export default function BookPage() {
  return (
    <Suspense>
      <BookingFlow />
      <ChatWidget />
    </Suspense>
  );
}
