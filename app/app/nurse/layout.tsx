import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import NurseTabs from "@/components/nurse/NurseTabs";

export const metadata = { robots: { index: false, follow: false } };

export default async function NurseLayout({ children }: { children: React.ReactNode }) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/nurse");
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (profile?.role !== "nurse") redirect(["admin", "ops"].includes(profile?.role) ? "/admin/requests" : "/login");
  return (
    <div className="m-shell">
      {children}
      <NurseTabs />
    </div>
  );
}
