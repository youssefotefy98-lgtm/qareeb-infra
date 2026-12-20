import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import AdminNav from "@/components/AdminNav";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("role, full_name").eq("id", user.id).single();
  if (!profile || !["admin", "ops"].includes(profile.role)) redirect("/login");

  return (
    <div className="shell">
      <AdminNav name={profile.full_name} role={profile.role} />
      <main className="main">{children}</main>
    </div>
  );
}
