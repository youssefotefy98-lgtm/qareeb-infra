import { Suspense } from "react";
import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import ActivityLog from "@/components/ActivityLog";

export default async function Page() {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  const { data } = await supabase.from("profiles").select("is_owner").eq("id", user?.id).single();
  if (!data?.is_owner) redirect("/admin");
  return <Suspense><ActivityLog /></Suspense>;
}
