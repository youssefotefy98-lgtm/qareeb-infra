import AdminDashboard from "@/components/AdminDashboard";
import InstallApp from "@/components/InstallApp";
import { BRAND } from "@/lib/site";

export default function AdminHome() {
  return (
    <>
      <div style={{ maxWidth: 520, marginBottom: 12 }}><InstallApp name={`إدارة ${BRAND.ar}`} why="تفتح الطلبات والروستر بلمسة من شاشة موبايلك." /></div>
      <AdminDashboard />
    </>
  );
}
