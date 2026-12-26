import AdminDashboard from "@/components/AdminDashboard";
import InstallApp from "@/components/InstallApp";
import { getT } from "@/lib/i18n-server";

export default async function AdminHome() {
  const { t } = await getT();
  return (
    <>
      <div style={{ maxWidth: 520, marginBottom: 12 }}><InstallApp name={t("إدارة {brand}")} why={t("تفتح الطلبات والروستر بلمسة من شاشة موبايلك.")} /></div>
      <AdminDashboard />
    </>
  );
}
