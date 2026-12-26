import { SITE_URL } from "@/lib/site";

export type Notify = (text: string, bad?: boolean) => void;
/** Runs a database call and tells the person how it went */
export type Act = (work: PromiseLike<{ error: unknown }>, done: string) => Promise<boolean>;

export const CHANNEL: Record<string, string> = {
  facebook: "بوستات فيسبوك", fb_ads: "إعلانات فيسبوك وإنستجرام", instagram: "إنستجرام", tiktok: "تيك توك", google: "بحث جوجل", maps: "خرايط جوجل",
  group: "جروبات فيسبوك", whatsapp: "واتساب", partner: "صيدلية أو دكتور", friend: "معارف", ai: "ChatGPT والمساعدين الأذكياء", other: "حاجة تانية", unknown: "مش معروف",
};
export const goLink = (code: string) => `${SITE_URL}/go/${code}`;

export async function copy(text: string, notify: Notify, done: string) {
  try { await navigator.clipboard.writeText(text); notify(done); } catch { notify("النسخ ماشتغلش، علّم على الكلام وانسخه بإيدك", true); }
}
