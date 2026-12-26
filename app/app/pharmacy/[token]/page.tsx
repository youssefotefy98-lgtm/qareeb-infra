import PharmacyOrder from "@/components/pharmacy/PharmacyOrder";
import { BRAND } from "@/lib/site";

// the address opens from this link, so it stays out of search engines and is not passed on to other sites
export const metadata = { title: `${BRAND.ar} · طلب مستلزمات`, robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function PharmacyOrderPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <PharmacyOrder token={token} />;
}
