import "server-only";
import { createHmac, timingSafeEqual } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SITE_URL } from "@/lib/site";

/**
 * Card payments through PayTabs (hosted page: the card number never touches our server).
 * Keys come from the server's environment. The order carries only its number and amount, never the patient or the service.
 * A payment counts only after we ask PayTabs ourselves; the callback and the return page just tell us when to ask.
 */
const API = (process.env.PAYTABS_URL || "https://secure-egypt.paytabs.com").replace(/\/$/, "");
const PROFILE = process.env.PAYTABS_PROFILE_ID || "";
const KEY = process.env.PAYTABS_SERVER_KEY || "";
export const cardReady = () => !!(PROFILE && KEY);

type Tran = { tran_ref?: string; tran_type?: string; cart_id?: string; cart_amount?: string | number; cart_currency?: string; redirect_url?: string;
  payment_result?: { response_status?: string; response_message?: string } };

async function call(path: string, body: Record<string, unknown>): Promise<unknown> {
  const r = await fetch(`${API}/payment/${path}`, {
    method: "POST", headers: { authorization: KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ profile_id: Number(PROFILE), ...body }), signal: AbortSignal.timeout(20000), cache: "no-store",
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw new Error(`paytabs ${path} ${r.status}: ${(j as { message?: string } | null)?.message || "no answer"}`);
  return j;
}

const order = (id: string, amount: number, code: number) =>
  ({ tran_class: "ecom", cart_id: id, cart_currency: "EGP", cart_amount: Number(amount), cart_description: `Request #${code}` });

/** Every transaction PayTabs holds for one of our orders */
async function transactions(id: string): Promise<Tran[]> {
  const j = await call("query", { cart_id: id });
  const list = (Array.isArray(j) ? j : Array.isArray((j as { transactions?: Tran[] }).transactions) ? (j as { transactions: Tran[] }).transactions : [j]) as Tran[];
  return list.filter((t) => t?.cart_id === id && !!t.tran_ref);
}
const is = (t: Tran, type: string) => (t.tran_type || "").toLowerCase() === type;
const status = (t: Tran) => t.payment_result?.response_status || "";

/** The page where the family types the card */
export async function openPayment(op: { id: string; amount: number; code: number }): Promise<string> {
  const t = (await call("request", { tran_type: "sale", ...order(op.id, op.amount, op.code), paypage_lang: "ar", hide_shipping: true,
    callback: `${SITE_URL}/api/card/callback`, return: `${SITE_URL}/api/card/return?op=${op.id}` })) as Tran;
  if (!t.redirect_url) throw new Error("paytabs request: no payment page");
  return t.redirect_url;
}

/** Asks PayTabs what happened to an order and records it. none = nobody typed a card for it */
export async function settlePayment(db: SupabaseClient, id: string): Promise<"done" | "failed" | "waiting" | "none"> {
  const sales = (await transactions(id)).filter((t) => is(t, "sale"));
  const paid = sales.filter((t) => status(t) === "A" && t.cart_currency === "EGP");
  for (const t of paid) {
    const { error } = await db.rpc("finish_card_payment", { p_op: id, p_ok: true, p_ref: t.tran_ref, p_amount: Number(t.cart_amount) });
    if (error) throw new Error(error.message);
  }
  if (paid.length) return "done";
  // H = held for a check, P = still on its way
  if (!sales.length) return "none";
  if (sales.some((t) => ["H", "P", ""].includes(status(t)))) return "waiting";
  const { error } = await db.rpc("finish_card_payment", { p_op: id, p_ok: false, p_ref: null, p_note: sales[sales.length - 1].payment_result?.response_message || null });
  if (error) throw new Error(error.message);
  return "failed";
}

export async function sendRefund(op: { id: string; amount: number; code: number; charge_ref: string }) {
  await call("request", { tran_type: "refund", ...order(op.id, op.amount, op.code), tran_ref: op.charge_ref });
}

/** open = PayTabs accepted it but has not finished, or never heard of it yet */
export async function settleRefund(db: SupabaseClient, op: { id: string; created_at: string }): Promise<"done" | "failed" | "open"> {
  const list = (await transactions(op.id)).filter((t) => is(t, "refund"));
  const good = list.find((t) => status(t) === "A");
  // never arrived: safe to let management try again
  const lost = !list.length && Date.now() - new Date(op.created_at).getTime() > 10 * 60000;
  if (!good && !lost && (!list.length || list.some((t) => ["H", "P", ""].includes(status(t))))) return "open";
  const { data, error } = await db.rpc("finish_card_refund", { p_op: op.id, p_ok: !!good, p_ref: good?.tran_ref ?? null, p_note: good ? null : list[0]?.payment_result?.response_message || null });
  if (error) throw new Error(error.message);
  return data as "done" | "failed";
}

/** The callback is signed with our key over the exact bytes sent */
export function signed(raw: string, signature: string | null): boolean {
  if (!KEY || !signature) return false;
  const a = Buffer.from(createHmac("sha256", KEY).update(raw).digest("hex")), b = Buffer.from(signature.trim().toLowerCase());
  return a.length === b.length && timingSafeEqual(a, b);
}
