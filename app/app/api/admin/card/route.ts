import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { foreignPage } from "@/lib/request-guard";
import { cardReady, sendRefund, settleRefund } from "@/lib/card";
import { errorText } from "@/lib/format";

/** Is the payment company's account connected on the server? */
export async function GET() {
  const { data: staff } = await (await supabaseServer()).rpc("is_staff");
  if (!staff) return NextResponse.json({ error: "الخطوة دي للإدارة بس" }, { status: 403 });
  return NextResponse.json({ ready: cardReady() });
}

/** POST { request, amount }: gives money back to the card. The database decides who may and how much */
export async function POST(req: Request) {
  const no = foreignPage(req); if (no) return no;
  const b = await req.json().catch(() => ({}));
  const supabase = await supabaseServer();          // as the signed-in user, never as the server
  const { data: staff } = await supabase.rpc("is_staff");
  if (!staff) return NextResponse.json({ error: "الخطوة دي للإدارة بس" }, { status: 403 });
  if (!cardReady()) return NextResponse.json({ error: "حساب الدفع بالفيزا مش متوصل" }, { status: 503 });
  const db = supabaseAdmin();
  const wait = NextResponse.json({ error: "الاسترداد اتبعت ولسه مستنيين رد شركة الدفع. ماترجّعش المبلغ بطريقة تانية، وارجع دوس تاني بعد 10 دقايق عشان تشوف النتيجة" }, { status: 409 });
  try {
    // an earlier refund without an answer comes first: sending another could give the money back twice
    const { data: open } = await supabase.from("card_ops").select("id, created_at").eq("request_id", b.request).eq("kind", "refund").eq("status", "open").maybeSingle();
    if (open) {
      const s = await settleRefund(db, open);
      if (s === "open") return wait;
      return s === "done" ? NextResponse.json({ ok: true, earlier: true }) : NextResponse.json({ error: "الاسترداد اللي قبله مانجحش. تقدر تجرّب تاني دلوقتي" }, { status: 409 });
    }
    const { data, error } = await supabase.rpc("start_card_refund", { p_request: b.request, p_amount: Number(b.amount) });
    if (error) return NextResponse.json({ error: errorText(error) }, { status: 400 });
    const op = data as { id: string; amount: number; code: number; charge_ref: string };
    await sendRefund(op).catch((e) => console.error("card refund", op.id, e));     // the question below decides, whatever this said
    const s = await settleRefund(db, { id: op.id, created_at: new Date().toISOString() });
    if (s === "open") return wait;
    return s === "done" ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "شركة الدفع رفضت الاسترداد. راجع الرصيد عندهم أو كلمهم" }, { status: 400 });
  } catch (e) {
    console.error("card refund", b.request, e);
    return wait;
  }
}
