import { Suspense } from "react";
import TrackView from "@/components/customer/TrackView";

export const metadata = { title: "قريب · متابعة طلبك", robots: { index: false } };

export default async function TrackPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <Suspense>
      <TrackView token={token} />
    </Suspense>
  );
}
