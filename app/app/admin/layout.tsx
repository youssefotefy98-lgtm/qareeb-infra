import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { isSplit } from "@/lib/hosts";
import AdminShell from "@/components/AdminNav";
import "./admin.css";
import { BRAND } from "@/lib/site";

// the admin panel installs as its own app with its own name
export const metadata = {
  robots: { index: false, follow: false },
  manifest: "/admin.webmanifest",
  icons: { icon: "/icons/admin-any-192.png", apple: "/icons/admin-apple-180.png" },
  appleWebApp: { capable: true, title: `إدارة ${BRAND.ar}`, statusBarStyle: "default" as const },
};
export const viewport = { themeColor: "#0A3542" };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/admin/login");
  const { data: profile } = await supabase.from("profiles").select("role, full_name, is_owner").eq("id", user.id).single();
  if (!profile || !["admin", "ops"].includes(profile.role)) redirect(profile?.role === "nurse" && !isSplit() ? "/nurse" : "/admin/login");

  return (
    <AdminShell name={profile.full_name} role={profile.role} isOwner={!!profile.is_owner}>{children}</AdminShell>
  );
}
