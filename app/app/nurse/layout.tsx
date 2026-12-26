import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { isSplit } from "@/lib/hosts";
import NurseTabs from "@/components/nurse/NurseTabs";
import { BRAND } from "@/lib/site";

// the nurse app installs as its own app with its own icon and start page
export const metadata = {
  robots: { index: false, follow: false },
  manifest: "/nurse.webmanifest",
  icons: { icon: "/icons/nurse-any-192.png", apple: "/icons/nurse-apple-180.png" },
  appleWebApp: { capable: true, title: `${BRAND.ar} ممرض`, statusBarStyle: "default" as const },
};
export const viewport = { themeColor: "#064E43" };

export default async function NurseLayout({ children }: { children: React.ReactNode }) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/nurse/login?next=/nurse");
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (profile?.role !== "nurse") redirect(["admin", "ops"].includes(profile?.role) && !isSplit() ? "/admin/requests" : "/nurse/login");
  return (
    <div className="m-shell">
      {children}
      <NurseTabs />
    </div>
  );
}
