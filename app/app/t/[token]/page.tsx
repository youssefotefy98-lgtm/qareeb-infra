import { Suspense } from "react";
import TrackView from "@/components/customer/TrackView";
import { getT } from "@/lib/i18n-server";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("{brand} · متابعة طلبك"), robots: { index: false } };
}

export default async function TrackPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <Suspense>
      <TrackView token={token} />
    </Suspense>
  );
}
