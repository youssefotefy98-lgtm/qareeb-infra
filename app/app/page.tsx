import Landing from "@/components/customer/Landing";
import { publicCatalog, publicPackages } from "@/lib/public-data";
import { SITE_URL } from "@/lib/site";

export const revalidate = 600;

export const metadata = {
  title: { absolute: "قريب | تمريض منزلي بممرضين مرخصين: حقن، محاليل، غيار جروح، رعاية مسنين" },
  description: "اطلب ممرض مرخّص لحد البيت: حقن ومحاليل، غيار جروح، تركيب كانيولا وقسطرة، مساعد تمريض، ورعاية مسنين وشيفتات 12 و24 ساعة ورعاية مركزة في البيت، وباقات بخصم. أسعار واضحة من قبل الحجز.",
  alternates: { canonical: SITE_URL + "/" },
};

export default async function Home({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const [{ ref }, catalog, packages] = await Promise.all([searchParams, publicCatalog(), publicPackages()]);
  return <Landing services={catalog.services} whatsapp={catalog.whatsapp} refCode={ref || null} packages={packages} />;
}
