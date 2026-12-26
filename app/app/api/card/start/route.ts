import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { cardReady, openPayment, settlePayment } from "@/lib/card";
import { errorText } from "@/lib/format";

const UUID = /^[0-9a-f-]{36}$/i;

/** POST { token, amount? } from the tracking page: answers with the payment page to open */
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  if (!UUID.test(String(b.token || ""))) return NextResponse.json({ error: "اللينك مش صحيح" }, { status: 400 });
  if (!cardReady()) return NextResponse.json({ error: "الدفع بالفيزا لسه مش متاح. كلمنا على واتساب" }, { status: 503 });
  const db = supabaseAdmin();
  try {
    // an earlier try may have gone through without us hearing: ask first, so nobody pays twice
    const { data: r } = await db.from("requests").select("id").eq("track_token", b.token).maybeSingle();
    if (r) {
      const { data: old } = await db.from("card_ops").select("id").eq("request_id", r.id).eq("kind", "charge").neq("status", "done")
        .gte("created_at", new Date(Date.now() - 2 * 86400000).toISOString()).order("created_at", { ascending: false }).limit(5);
      for (const o of (old || []) as { id: string }[]) {
        const s = await settlePayment(db, o.id);
        if (s === "done") return NextResponse.json({ paid: true });
        if (s === "waiting") return NextResponse.json({ error: "فيه دفعة ليك لسه بتتراجع عند البنك. ماتدفعش تاني، وهنبعتلك على واتساب أول ما تتأكد" }, { status: 409 });
      }
    }
    const amount = b.amount == null ? null : Number(b.amount);
    const { data, error } = await db.rpc("start_card_payment", { p_token: b.token, p_amount: amount });
    if (error) return NextResponse.json({ error: errorText(error) }, { status: 400 });
    return NextResponse.json({ url: await openPayment(data as { id: string; amount: number; code: number }) });
  } catch (e) {
    console.error("card start", e);
    return NextResponse.json({ error: "صفحة الدفع مش بتفتح دلوقتي. جرّب بعد شوية أو كلمنا على واتساب" }, { status: 502 });
  }
}
