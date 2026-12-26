import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { foreignPage } from "@/lib/request-guard";
import { normalizePhone, phoneToEmail } from "@/lib/nurse-login";

async function requireStaff() {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  return data && ["admin", "ops"].includes(data.role) ? user : null;
}

function makePassword() {
  // 10 small letters and digits, without the ones that look alike: too many to guess, still easy to type on a phone
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  const a = new Uint32Array(10);
  crypto.getRandomValues(a);
  return Array.from(a, (x) => chars[x % chars.length]).join("");
}

// Create a nurse account: auth user + profile + nurse row
export async function POST(req: Request) {
  const no = foreignPage(req); if (no) return no;
  if (!(await requireStaff())) return NextResponse.json({ error: "مش مسموح" }, { status: 403 });
  const b = await req.json();
  const phone = normalizePhone(String(b.phone || ""));
  if (!/^01[0125][0-9]{8}$/.test(phone)) return NextResponse.json({ error: "رقم الموبايل مش صحيح" }, { status: 400 });
  if (!b.full_name || !b.category) return NextResponse.json({ error: "الاسم والفئة مطلوبين" }, { status: 400 });

  const admin = supabaseAdmin();
  if (b.applicant_id) {
    // the account is step 4: only after the orientation, and only once
    const { data: a } = await admin.from("applicants").select("stage, nurse_id").eq("id", b.applicant_id).maybeSingle();
    if (!a || a.stage !== "documents") return NextResponse.json({ error: "لازم يعدّي الأورينتيشن الأول" }, { status: 400 });
    if (a.nurse_id) return NextResponse.json({ error: "الحساب ده اتعمل خلاص. لو محتاج باسورد جديد اعمله من صفحة الممرضين" }, { status: 400 });
  }
  const password = makePassword();
  const { data: created, error: authError } = await admin.auth.admin.createUser({
    email: phoneToEmail(phone), password, email_confirm: true,
    user_metadata: { full_name: b.full_name, phone },
  });
  if (authError || !created.user) {
    const exists = /already/i.test(authError?.message || "");
    return NextResponse.json({ error: exists ? "فيه حساب بالرقم ده قبل كده" : authError?.message }, { status: 400 });
  }
  const id = created.user.id;
  const p = await admin.from("profiles").insert({ id, role: "nurse", full_name: b.full_name, phone });
  const n = p.error ? p : await admin.from("nurses").insert({
    profile_id: id, full_name: b.full_name, phone, gender: b.gender || null, category: b.category,
    // from hiring: stays "onboarding" until papers and contract are done, then the database activates it
    status: b.applicant_id ? "onboarding" : "approved", zone_ids: (b.zone_ids || []).map(Number),
    home_lat: b.home_lat ?? null, home_lng: b.home_lng ?? null,
  }).select("id").single();
  if (n.error) {
    await admin.auth.admin.deleteUser(id);   // don't leave a half-made account
    return NextResponse.json({ error: n.error.message }, { status: 400 });
  }
  const nurseId = (n.data as { id: string } | null)?.id;
  // hired from the hiring board: link the applicant (moves them to "papers and contract")
  if (b.applicant_id && nurseId) {
    const { error } = await admin.rpc("link_applicant_nurse", { p_applicant: b.applicant_id, p_nurse: nurseId });
    if (error) return NextResponse.json({ error: "الحساب اتعمل بس ماتربطش بالتقديم: " + error.message }, { status: 500 });
  }
  return NextResponse.json({ phone, password, nurse_id: nurseId });
}

// New password for an existing nurse
export async function PATCH(req: Request) {
  const no = foreignPage(req); if (no) return no;
  if (!(await requireStaff())) return NextResponse.json({ error: "مش مسموح" }, { status: 403 });
  const { nurse_id } = await req.json();
  const admin = supabaseAdmin();
  const { data: nurse } = await admin.from("nurses").select("profile_id, phone").eq("id", nurse_id).single();
  if (!nurse?.profile_id) return NextResponse.json({ error: "الممرض ملوش حساب" }, { status: 404 });
  const password = makePassword();
  const { error } = await admin.auth.admin.updateUserById(nurse.profile_id, { password });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ phone: nurse.phone, password });
}
