import { Suspense } from "react";
import Landing from "@/components/customer/Landing";

export const metadata = {
  title: "قريب · ممرض لحد بيتك في بدر والشروق ومدينتي",
  description: "ممرضين مرخصين من النقابة لزيارات الحقن والمحاليل والغيار والكانيولا والقسطرة ومرافقة المرضى في البيت. الحساب بعد الزيارة.",
};

export default function Home() {
  return (
    <Suspense>
      <Landing />
    </Suspense>
  );
}
