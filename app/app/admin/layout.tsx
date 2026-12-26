import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { isSplit } from "@/lib/hosts";
import { getLang, getT } from "@/lib/i18n-server";
import { ADMIN } from "@/lib/en";
import I18n from "@/components/I18n";
import AdminShell from "@/components/AdminNav";
import "./admin.css";

// the admin panel installs as its own app ("إدارة {brand}")
export async function generateMetadata() {
  const { t } = await getT();
  return {
    robots: { index: false, follow: false },
    manifest: "/admin.webmanifest",
    icons: { icon: "/icons/admin-any-192.png", apple: "/icons/admin-apple-180.png" },
    appleWebApp: { capable: true, title: t("إدارة {brand}"), statusBarStyle: "default" as const },
  };
}
export const viewport = { themeColor: "#0A3A32" };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/admin/login");
  const { data: profile } = await supabase.from("profiles").select("role, full_name, is_owner").eq("id", user.id).single();
  if (!profile || !["admin", "ops"].includes(profile.role)) redirect(profile?.role === "nurse" && !isSplit() ? "/nurse" : "/admin/login");

  const lang = await getLang();
  return (
    <I18n lang={lang} dict={lang === "en" ? ADMIN : undefined} inBrowser>
      <AdminShell name={profile.full_name} role={profile.role} isOwner={!!profile.is_owner}>{children}</AdminShell>
    </I18n>
  );
}
