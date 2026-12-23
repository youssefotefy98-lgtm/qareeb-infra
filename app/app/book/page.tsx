import { Suspense } from "react";
import BookingFlow from "@/components/customer/BookingFlow";
import ChatWidget from "@/components/customer/ChatWidget";

export const metadata = { title: "اطلب ممرض · قريب", description: "اطلب ممرض لحد البيت في بدر والشروق ومدينتي" };

export default function BookPage() {
  return (
    <Suspense>
      <BookingFlow />
      <ChatWidget />
    </Suspense>
  );
}
