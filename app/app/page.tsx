import Landing from "@/components/customer/Landing";
import { publicCatalog, publicPackages, publicProof } from "@/lib/public-data";
import { pageMeta } from "@/lib/seo";

export const revalidate = 600;

export const generateMetadata = () => pageMeta({
  title: "تمريض منزلي في القاهرة والجيزة: ممرض لحد البيت",
  description: "ممرض مرخّص أو مساعد تمريض لحد البيت: حقن ومحاليل، غيار جروح، قسطرة، رعاية مسنين وشيفتات 12 و24 ساعة. اعرف السعر قبل الدفع وتابع الزيارة خطوة بخطوة.",
  path: "/",
});

export default async function Home({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const [{ ref }, catalog, packages, proof] = await Promise.all([searchParams, publicCatalog(), publicPackages(), publicProof()]);
  return <Landing services={catalog.services} whatsapp={catalog.whatsapp} refCode={ref || null} packages={packages} reviews={proof.reviews} stats={proof.stats} />;
}
