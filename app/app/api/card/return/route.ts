import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { settlePayment } from "@/lib/card";
import { SITE_URL } from "@/lib/site";

/** The family comes back from the payment page (PayTabs posts a form): record the result and show the tracking page */
async function back(req: Request) {
  const id = new URL(req.url).searchParams.get("op") || "";
  const db = supabaseAdmin();
  const { data } = /^[0-9a-f-]{36}$/i.test(id)
    ? await db.from("card_ops").select("requests(track_token)").eq("id", id).eq("kind", "charge").maybeSingle() : { data: null };
  const token = (data as unknown as { requests: { track_token: string } } | null)?.requests.track_token;
  if (!token) return NextResponse.redirect(SITE_URL, 303);
  const s = await settlePayment(db, id).catch((e) => { console.error("card return", id, e); return "waiting"; });
  return NextResponse.redirect(`${SITE_URL}/t/${token}?card=${s}`, 303);
}
export { back as GET, back as POST };
