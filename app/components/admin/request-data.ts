import { type RequestStatus } from "@/lib/format";
import { depositMissing, type PaymentRow } from "@/components/PaymentPanel";
import type { Session } from "@/components/SessionPanel";
import type { StageKey } from "@/lib/admin";

export type Nurse = { full_name: string; phone: string; gender: string | null };
export type Offer = {
  id: string; status: string; sent_at: string; expires_at: string | null;
  whatsapp_sent_at: string | null; responded_at: string | null; decline_reason: string | null; nurses: Nurse | null;
};
export type Req = {
  id: string; code: number; status: RequestStatus; urgent: boolean; scheduled_at: string; source: string;
  admin_note: string | null; list_price: number | null; discount_amount: number; discount_reason: string | null;
  promo_code: string | null; subtotal: number | null; nurse_amount: number | null; partner_amount: number | null;
  company_amount: number | null; total: number | null; created_at: string;
  services: { name_ar: string; kind: string; hours: number } | null;
  patients: {
    id: string; full_name: string; age: number | null; gender: string | null; diagnosis: string | null; allergies: string | null;
    address: string; lat: number | null; lng: number | null; zones: { name_ar: string } | null; district?: string | null;
  } | null;
  customers: { full_name: string; phone: string } | null;
  partners: { name: string } | null;
  offers: Offer[];
  deposit_due: number; paid_amount: number; payment_status: string; deposit_waived_note: string | null;
  payments: PaymentRow[];
  package_id: number | null; sessions: number; every_days: number; unit_price: number | null;
  refund_due: number; refunded_amount: number; cancelled_by: string | null; cancel_reason: string | null;
  track_token: string; customer_note: string | null; local_name: string | null; local_phone: string | null; updated_at: string;
  packages: { name_ar: string } | null;
  visits: Session[];
  price_confirmed_at: string | null; price_note: string | null; estimate_total: number | null;
  chosen: { full_name: string } | null; chosen_only: boolean;
};
export type Suggestion = {
  nurse_id: string; full_name: string; category: string; distance_km: number | null;
  available: boolean; points: number; rating: number | null; score: number;
};

export const SELECT = `id, code, status, urgent, scheduled_at, source, admin_note, list_price, discount_amount, discount_reason,
  promo_code, subtotal, nurse_amount, partner_amount, company_amount, total, created_at,
  deposit_due, paid_amount, payment_status, deposit_waived_note,
  package_id, sessions, every_days, unit_price, refund_due, refunded_amount, cancelled_by, cancel_reason,
  price_confirmed_at, price_note, estimate_total, track_token, customer_note, local_name, local_phone, updated_at,
  chosen_only, chosen:nurses!requests_chosen_nurse_fkey(full_name),
  packages(name_ar), visits(id, status, starts_at, ends_at, session_no, nurse_amount, nurse_id, open_since, urgent_at, urgent_closed_at, reading_alert, reading_alert_at, reading_closed_at, nurse_out_at, confirm_asked_at, nurse_confirmed_at, started_at, ended_at, due_at, end_reason, end_note, early_seen_at,
    nurses!visits_nurse_id_fkey(full_name, phone), shift_claims(id, status, created_at, nurses!shift_claims_nurse_id_fkey(full_name, phone))),
  payments(id, amount, method, status, source, reference, receipt_path, note, created_at, collected_by_nurse, kind),
  services(name_ar, kind, hours),
  patients(id, full_name, age, gender, diagnosis, allergies, address, lat, lng, district, zones(name_ar)),
  customers(full_name, phone),
  partners(name),
  offers(id, status, sent_at, expires_at, whatsapp_sent_at, responded_at, decline_reason, nurses(full_name, phone, gender))`;

/** Why a nurse said no, in the nurse app's own choices */
export const DECLINE_LABEL: Record<string, string> = { day: "مش فاضي اليوم ده", far: "المكان بعيد", pay: "المبلغ قليل", skill: "الخدمة مش بيعملها", other: "سبب تاني" };

/** The offer that matters: the one a nurse took, otherwise the newest */
export function latestOffer(r: Req) {
  const list = [...(r.offers || [])].sort((a, b) => b.sent_at.localeCompare(a.sent_at));
  return list.find((o) => o.status === "accepted" || o.status === "confirmed") || list[0];
}
export function openOffers(r: Req) {
  return (r.offers || []).filter((o) => o.status === "sent").sort((a, b) => a.sent_at.localeCompare(b.sent_at));
}
export const moneyPending = (r: Req) => (r.payments || []).some((p) => p.status === "pending");
export const refundOwed = (r: Req) => Number(r.refund_due) > Number(r.refunded_amount);

/** Same rules as admin_queue() in the database */
export function stageOf(r: Req): StageKey | null {
  if (["new", "offered", "nurse_accepted"].includes(r.status) && !r.price_confirmed_at) return "price";
  if (r.status === "new" || r.status === "offered") return "nurse";
  if (r.status === "nurse_accepted") return depositMissing(r) ? "deposit" : "confirm";
  if (r.status === "confirmed") return "upcoming";
  if (r.status === "in_progress") return "active";
  return null;
}

// minutes a request may sit in a stage before it is shown as late
const LIMIT: Partial<Record<StageKey, number>> = { price: 30, nurse: 30, deposit: 180, confirm: 15 };

/** Since when the request has been in its stage, and whether that is too long */
export function waitingOf(r: Req, stage: StageKey | null): { since: string | null; late: boolean } {
  const offer = latestOffer(r);
  const last = (...v: (string | null | undefined)[]) => v.filter(Boolean).sort((a, b) => a!.localeCompare(b!)).pop() || null;
  let since: string | null = null;
  if (stage === "price") since = r.created_at;
  else if (stage === "nurse") since = last(offer?.responded_at, offer?.sent_at, r.price_confirmed_at, r.created_at);
  else if (stage === "deposit") since = last(offer?.responded_at, r.price_confirmed_at);
  else if (stage === "confirm") since = last(offer?.responded_at, r.price_confirmed_at, ...(r.payments || []).filter((p) => p.status === "confirmed").map((p) => p.created_at));
  if (stage === "upcoming") {
    const v = (r.visits || []).find((x) => ["scheduled", "confirmed"].includes(x.status));
    return { since: null, late: !!v && new Date(v.starts_at).getTime() - Date.now() < 30 * 60000 };
  }
  const limit = stage ? LIMIT[stage] : undefined;
  return { since, late: !!since && !!limit && Date.now() - new Date(since).getTime() > limit * 60000 };
}
