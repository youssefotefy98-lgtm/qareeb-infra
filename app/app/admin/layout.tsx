import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import AdminNav from "@/components/AdminNav";

// the admin panel installs as its own app ("إدارة قريب")
export const metadata = {
  robots: { index: false, follow: false },
  manifest: "/admin.webmanifest",
  icons: { icon: "/icons/admin-any-192.png", apple: "/icons/admin-apple-180.png" },
  appleWebApp: { capable: true, title: "إدارة قريب", statusBarStyle: "default" as const },
};
export const viewport = { themeColor: "#1E293B" };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/admin/login");
  const { data: profile } = await supabase.from("profiles").select("role, full_name, is_owner").eq("id", user.id).single();
  if (!profile || !["admin", "ops"].includes(profile.role)) redirect(profile?.role === "nurse" ? "/nurse" : "/admin/login");

  return (
    <div className="shell">
      <AdminNav name={profile.full_name} role={profile.role} isOwner={!!profile.is_owner} />
      <main className="main">{children}</main>
    </div>
  );
}
