import { Suspense } from "react";
import BookingFlow from "@/components/customer/BookingFlow";
import { pageMeta } from "@/lib/seo";
import ChatWidget from "@/components/customer/ChatWidget";
import { getT } from "@/lib/i18n-server";

export const generateMetadata = () => pageMeta({ title: "اطلب ممرض لحد البيت", path: "/book",
  description: "اطلب ممرض أو مساعد تمريض لحد البيت في القاهرة والجيزة: احكي الحالة في دقيقتين، ومختص يراجعها ويبعتلك السعر قبل أي دفع." });

export default async function BookPage() {
  const { t } = await getT();
  return (
    <Suspense fallback={<div className="m-shell"><header className="m-head"><h1>{t("اطلب ممرض لحد البيت")}</h1><p className="sub">{t("احكي الحالة في دقيقتين، ومختص يراجعها ويبعتلك السعر قبل أي دفع.")}</p></header></div>}>
      <BookingFlow />
      <ChatWidget />
    </Suspense>
  );
}
