import Landing from "@/components/customer/Landing";
import { publicCatalog, publicPackages, publicProof } from "@/lib/public-data";
import { SITE_URL } from "@/lib/site";

export const revalidate = 600;

export const metadata = {
  title: { absolute: "قريب | تمريض منزلي بممرضين مرخصين: حقن، محاليل، غيار جروح، رعاية مسنين" },
  description: "اطلب ممرض مرخّص لحد البيت: حقن ومحاليل، غيار جروح، تركيب كانيولا وقسطرة، مساعد تمريض، ورعاية مسنين وشيفتات 12 و24 ساعة ورعاية مركزة في البيت، وباقات بخصم. تابع الممرض لحد البيت، وتقرير بعد كل زيارة.",
  alternates: { canonical: SITE_URL + "/" },
};

export default async function Home({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const [{ ref }, catalog, packages, proof] = await Promise.all([searchParams, publicCatalog(), publicPackages(), publicProof()]);
  return <Landing services={catalog.services} whatsapp={catalog.whatsapp} refCode={ref || null} packages={packages} reviews={proof.reviews} stats={proof.stats} />;
}
