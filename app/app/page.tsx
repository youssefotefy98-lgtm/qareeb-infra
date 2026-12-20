import { Suspense } from "react";
import BookingFlow from "@/components/customer/BookingFlow";

export const metadata = { title: "قريب · تمريض في بيتك", description: "اطلب ممرض لحد البيت في بدر والشروق ومدينتي" };

export default function Home() {
  return (
    <Suspense>
      <BookingFlow />
    </Suspense>
  );
}
