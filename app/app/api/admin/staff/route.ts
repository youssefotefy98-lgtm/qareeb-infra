import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

// Only the owner manages the management team
async function requireOwner() {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("profiles").select("id, full_name, is_owner").eq("id", user.id).single();
  return data?.is_owner ? data : null;
}

function makePassword() {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const a = new Uint32Array(12);
  crypto.getRandomValues(a);
  return Array.from(a, (x) => chars[x % chars.length]).join("");
}

async function log(owner: { id: string; full_name: string }, action: string, target: string, details: object) {
  await supabaseAdmin().from("activity_log").insert({ actor_id: owner.id, actor_name: owner.full_name, kind: "action", action, target, details });
}

export async function GET() {
  if (!(await requireOwner())) return NextResponse.json({ error: "مش مسموح" }, { status: 403 });
  const admin = supabaseAdmin();
  const { data: staff } = await admin.from("profiles").select("id, full_name, email, phone, role, is_owner, created_at")
    .in("role", ["admin", "ops"]).order("created_at");
  const out = await Promise.all((staff || []).map(async (p) => {
    const [{ data: u }, { data: last }] = await Promise.all([
      admin.auth.admin.getUserById(p.id),
      admin.from("activity_log").select("at").eq("actor_id", p.id).order("at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    const bannedUntil = u?.user?.banned_until ? new Date(u.user.banned_until) : null;
    return { ...p, email: p.email || u?.user?.email, last_sign_in: u?.user?.last_sign_in_at || null,
             last_activity: last?.at || null, disabled: !!bannedUntil && bannedUntil > new Date() };
  }));
  return NextResponse.json({ staff: out });
}

// Add a management member (full access, like the owner, minus this page and the activity log)
export async function POST(req: Request) {
  const owner = await requireOwner();
  if (!owner) return NextResponse.json({ error: "مش مسموح" }, { status: 403 });
  const b = await req.json();
  const email = String(b.email || "").trim().toLowerCase();
  const full_name = String(b.full_name || "").trim();
  const role = b.role === "ops" ? "ops" : "admin";
  const phone = String(b.phone || "").replace(/[^0-9]/g, "") || null;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return NextResponse.json({ error: "الإيميل مش صحيح" }, { status: 400 });
  if (full_name.length < 3) return NextResponse.json({ error: "اكتب الاسم بالكامل" }, { status: 400 });

  const admin = supabaseAdmin();
  const password = makePassword();
  const { data: created, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name } });
  if (error || !created.user) {
    return NextResponse.json({ error: /already/i.test(error?.message || "") ? "فيه حساب بالإيميل ده قبل كده" : error?.message }, { status: 400 });
  }
  const p = await admin.from("profiles").insert({ id: created.user.id, role, full_name, email, phone });
  if (p.error) {
    await admin.auth.admin.deleteUser(created.user.id);
    return NextResponse.json({ error: p.error.message }, { status: 400 });
  }
  await log(owner, "team.add", created.user.id, { full_name, email, role });
  return NextResponse.json({ email, password });
}

// reset = new password · disable = stop the account from signing in · enable = allow again
export async function PATCH(req: Request) {
  const owner = await requireOwner();
  if (!owner) return NextResponse.json({ error: "مش مسموح" }, { status: 403 });
  const { id, action } = await req.json();
  if (id === owner.id && action === "disable") return NextResponse.json({ error: "ماينفعش توقف حسابك انت" }, { status: 400 });
  const admin = supabaseAdmin();
  const { data: target } = await admin.from("profiles").select("full_name, email, role").eq("id", id).single();
  if (!target || !["admin", "ops"].includes(target.role)) return NextResponse.json({ error: "الحساب ده مش من الإدارة" }, { status: 404 });

  if (action === "reset") {
    const password = makePassword();
    const { error } = await admin.auth.admin.updateUserById(id, { password });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    await log(owner, "team.reset_password", id, { full_name: target.full_name });
    return NextResponse.json({ email: target.email, password });
  }
  if (action === "disable" || action === "enable") {
    const { error } = await admin.auth.admin.updateUserById(id, { ban_duration: action === "disable" ? "876000h" : "none" });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    await log(owner, action === "disable" ? "team.disable" : "team.enable", id, { full_name: target.full_name });
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "طلب مش معروف" }, { status: 400 });
}
