import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { isSplit } from "@/lib/hosts";
import { getLang, getT } from "@/lib/i18n-server";
import { NURSE } from "@/lib/en";
import I18n from "@/components/I18n";
import NurseTabs from "@/components/nurse/NurseTabs";

// the nurse app installs as its own app ("{brand} ممرض") with its own icon and start page
export async function generateMetadata() {
  const { t } = await getT();
  return {
    robots: { index: false, follow: false },
    manifest: "/nurse.webmanifest",
    icons: { icon: "/icons/nurse-any-192.png", apple: "/icons/nurse-apple-180.png" },
    appleWebApp: { capable: true, title: t("{brand} ممرض"), statusBarStyle: "default" as const },
  };
}
export const viewport = { themeColor: "#0A3542" };

export default async function NurseLayout({ children }: { children: React.ReactNode }) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/nurse/login?next=/nurse");
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (profile?.role !== "nurse") redirect(["admin", "ops"].includes(profile?.role) && !isSplit() ? "/admin/requests" : "/nurse/login");
  const lang = await getLang();
  return (
    <I18n lang={lang} dict={lang === "en" ? NURSE : undefined} inBrowser>
      <div className="m-shell">
        {children}
        <NurseTabs />
      </div>
    </I18n>
  );
}
