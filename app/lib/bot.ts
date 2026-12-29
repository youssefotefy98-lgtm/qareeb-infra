import "server-only";
import { errorText } from "@/lib/format";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { BRAND, SITE_URL } from "@/lib/site";
import { askBrain, type Turn } from "@/lib/bot-ai";
import { YES, dropGreeting, dropQuestions, findPhone, isDanger, isTalk, norm, type BrainReply } from "@/lib/bot-brain";
import { alertTeam } from "@/lib/bot-handoff";

/**
 * Qareeb booking bot: one conversation engine for the website chat and WhatsApp.
 *
 * Every message goes through the same steps:
 * 1. danger words get the ambulance number first;
 * 2. a plain answer to the question asked (a number, an option, a name) is taken as it is, without the model;
 * 3. anything else goes to the model (lib/bot-brain.ts), which returns a short reply and the details it understood;
 * 4. code checks those details, asks for the first one still missing, writes prices and the summary, and books
 *    through public_book, exactly like the booking form.
 * When the model is not available, the fixed questions carry the customer to the same booking.
 */

export type BotReply = { messages: string[]; options?: string[] };
type Data = {
  service_id?: number; service_name?: string; service_kind?: string;
  zone_id?: number; zone_name?: string; district?: string; address?: string; lat?: number; lng?: number;
  asap?: boolean; day?: string; hour?: number; at?: string;
  patient_name?: string; age?: number | null; customer_name?: string; phone?: string; note?: string | null;
  code?: number; token?: string;
  package_id?: number | null; package_name?: string;      // undefined = not asked yet, null = one visit
  ask?: { kind: "human" | "complaint" | "emergency"; text: string };   // why they want a person, while the number is being asked for
  hist?: Turn[];                                           // the last few messages, for the model
};
type Session = { id: string; channel: string; step: string; data: Data; turns: number; updated_at: string };

const RESTART = ["0", "ابدأ", "ابدا", "من الأول", "ابدأ من الأول", "طلب جديد", "start", "restart"];
const CANCEL = ["إلغاء", "الغاء", "إلغي الطلب", "عايز ألغي"];
const HELP = ["مساعدة", "كلم حد", "كلّم حد", "عايز أكلم حد", "help"];
const GREET = ["السلام عليكم", "سلام عليكم", "سلام", "أهلا", "أهلاً", "هاي", "صباح الخير", "مساء الخير", "الو", "hi", "hello", "لو سمحت"];
const SKIP = ["تخطي", "مفيش", "لا", "لأ", "لا مفيش", "-"];
const CONFIRM = ["أكّد الطلب", "عايز أعدّل حاجة", "ابدأ من الأول"];
const EDIT = ["الخدمة", "الميعاد", "المكان والعنوان", "المريض", "بيانات التواصل", "الملاحظة"];
const DAY_LABELS = ["النهارده", "بكرة", "بعد بكرة"];
const HOURS = [9, 11, 13, 15, 17, 19, 21];

const PRICE_TALK = /سعر|بكام|اسعار|تكلف|تمن|جنيه/;
const isOne = (input: string, list: string[]) => list.some((w) => norm(w) === norm(input).replace(/[.!،]+$/, ""));

type PayInfo = { required: boolean; deposit_due: number; deposit_left: number; left: number; status: string;
  card?: boolean; instapay: string | null; wallet: string | null; account_name: string | null };

/** How much to transfer now and where; null when nothing is due before the visit */
export async function paymentText(token: string, code: number, channel: string): Promise<string | null> {
  const { data } = await supabaseAdmin().rpc("public_track", { p_token: token });
  const t = data as { payment?: PayInfo; sessions?: number; price_confirmed?: boolean } | null;
  const p = t?.payment;
  // the price is not final yet: it waits for the patient's details, or for management. Nothing is asked for before that
  if (t?.price_confirmed === false) return null;
  if (!p || !p.required || Number(p.deposit_left) <= 0 || p.status === "waived") return null;
  const what = Number(t?.sessions) > 1 ? (Number(p.deposit_left) >= Number(p.left) ? "قيمة الباقة" : "أول أسبوع من الباقة")
    : Number(p.deposit_left) >= Number(p.left) ? "المبلغ" : "دفعة تأكيد الحجز";
  if (p.card) return `💳 عشان الحجز يتأكد والممرض يتحرك، ادفع ${what} ${Number(p.deposit_left)} ج بالفيزا من لينك المتابعة: ${SITE_URL}/t/${token}`;
  const L = [`💳 عشان الحجز يتأكد والممرض يتحرك، حوّل ${what} ${Number(p.deposit_left)} ج` +
    (Number(p.left) > Number(p.deposit_left) ? ` (أو المبلغ كامل ${Number(p.left)} ج)` : "") + "."];
  if (p.instapay) L.push(`إنستاباي: ${p.instapay}`);
  if (p.wallet) L.push(`محفظة: ${p.wallet}`);
  // the transfer details are not filled in on the prices page yet: never leave the customer with an empty line
  if (!p.instapay && !p.wallet) { L.push(`بيانات التحويل هتوصلك من فريق ${BRAND.ar} في رسالة حالاً.`); return L.join("\n"); }
  if (p.account_name) L.push(`باسم: ${p.account_name}`);
  L.push(`واكتب في ملاحظة التحويل: طلب #${code}`);
  L.push(channel === "whatsapp" ? "وبعدها ابعت صورة التحويل هنا في الشات." : "وبعدها ارفع صورة التحويل من لينك المتابعة.");
  return L.join("\n");
}

/** Picks an option by its number or by (part of) its text */
function pick(input: string, options: string[]): number {
  const t = norm(input);
  const n = Number(t);
  if (Number.isInteger(n) && n >= 1 && n <= options.length) return n - 1;
  const exact = options.findIndex((o) => norm(o) === t);
  if (exact >= 0) return exact;
  // part of an option's text counts only when it points at one option ("شيفت" alone could be six services)
  const part = options.map((o, i) => (t.length >= 3 && norm(o).includes(t) ? i : -1)).filter((i) => i >= 0);
  return part.length === 1 ? part[0] : -1;
}

function cairoParts(d: Date) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value || "";
  return { date: `${g("year")}-${g("month")}-${g("day")}`, hour: Number(g("hour")) };
}
/** "2027-01-05" + 17 (Cairo) → ISO, safe across daylight saving */
function cairoToIso(date: string, hour: number) {
  const guess = new Date(`${date}T${String(hour).padStart(2, "0")}:00:00Z`);
  for (const off of [2, 3]) {
    const t = new Date(guess.getTime() - off * 3600000);
    const c = cairoParts(t);
    if (c.date === date && c.hour === hour) return t.toISOString();
  }
  return new Date(guess.getTime() - 2 * 3600000).toISOString();
}
function dayOptions() {
  const out: { label: string; date: string }[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(Date.now() + i * 86400000);
    const { date } = cairoParts(d);
    const label = i < 3 ? DAY_LABELS[i] : d.toLocaleDateString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", weekday: "long", day: "numeric", month: "short" });
    out.push({ label, date });
  }
  return out;
}
const hourLabel = (h: number) => (h < 12 ? `${h} الصبح` : h <= 13 ? `${h > 12 ? h - 12 : 12} الضهر` : h < 17 ? `${h - 12} العصر` : h < 19 ? `${h - 12} المغرب` : `${h - 12} بالليل`);
function hourOptions(date: string) {
  const now = cairoParts(new Date());
  return HOURS.filter((h) => date !== now.date || h >= now.hour + 2);
}
const fmtWhen = (d: Data) => d.asap ? "في أقرب وقت" : new Date(d.at!).toLocaleString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });

async function services() {
  const { data } = await supabaseAdmin().from("services").select("id, name_ar, kind, description").eq("active", true).order("id");
  return (data || []) as { id: number; name_ar: string; kind: string; description: string | null }[];
}
type BotPkg = { id: number; name_ar: string; service_id: number; total: number; unit_price: number; discount: number; sessions: number; kind: string; first_payment: number };
async function packagesFor(serviceId?: number) {
  const { data } = await supabaseAdmin().rpc("public_packages", {});
  return ((data || []) as BotPkg[]).filter((p) => p.service_id === serviceId);
}
// prices in the chat are estimates: the final price depends on the case
const pkgLabel = (p: BotPkg) => `${p.name_ar} — حوالي ${Number(p.total).toLocaleString("en-US")} ج (وفّر ${Math.round(Number(p.discount) * 100)}%)`;

async function zones() {
  const { data } = await supabaseAdmin().from("zones").select("id, name_ar").eq("active", true).order("id");
  return (data || []) as { id: number; name_ar: string }[];
}
async function supportNumber() {
  const { data } = await supabaseAdmin().rpc("public_contact");
  return (data as { whatsapp: string | null } | null)?.whatsapp || null;
}

const egp = (n: number) => `${Math.round(n).toLocaleString("en-US")} ج`;
async function startingPrice(service: number, zone?: number, urgent = false) {
  const { data } = await supabaseAdmin().rpc("public_quote", { p_service: service, p_zone: zone ?? null, p_urgent: urgent });
  return Number((data as { price: number }[] | null)?.[0]?.price ?? 0);
}
/** The only place a price for a question comes from: the pricing page, never the model */
async function priceLine(service: { id: number; name_ar: string }, zone?: number): Promise<string> {
  const one = await startingPrice(service.id, zone);
  if (!one) return "السعر بيتحدد من بيانات المريض، وهيوصلك قبل أي دفع.";
  const pk = await packagesFor(service.id);
  return [`💰 ${service.name_ar}: السعر المبدئي من ${egp(one)}.`, ...pk.map((p) => `• ${pkgLabel(p)}`),
    "السعر النهائي على حسب بيانات المريض، وبيوصلك قبل أي دفع."].join("\n");
}

const OPENING = `أهلاً بيك في ${BRAND.ar} 💚 معاك مساعد ${BRAND.ar} الآلي. احكيلي المريض محتاج إيه، أو اختار الخدمة، وهقولك السعر المبدئي وأحجزلك من هنا.`;

/** What the bot asks at a step */
async function prompt(step: string, d: Data, channel: string): Promise<BotReply> {
  switch (step) {
    case "service": return { messages: ["المريض محتاج خدمة إيه؟"], options: (await services()).map((s) => s.name_ar) };
    case "plan": {
      const one = await startingPrice(d.service_id!, d.zone_id);
      return { messages: ["محتاجها مرة واحدة ولا كذا يوم؟ الباقات أوفر.\nالأسعار دي مبدئية، والنهائي على حسب حالة المريض."], options: [`مرة واحدة — من ${egp(one)}`, ...(await packagesFor(d.service_id)).map(pkgLabel)] };
    }
    case "zone": return { messages: ["المريض في أنهي محافظة؟"], options: (await zones()).map((z) => z.name_ar) };
    case "district": return { messages: ["في أنهي حي أو منطقة؟ (مثلاً: مدينة نصر، المعادي، الدقي)"] };
    case "address": return { messages: [channel === "whatsapp"
      ? "اكتب العنوان بالتفصيل: الشارع، رقم العمارة، الدور، الشقة، وعلامة مميزة. ولو تقدر ابعت اللوكيشن 📍 كمان."
      : "اكتب العنوان بالتفصيل: الشارع، رقم العمارة، الدور، الشقة، وعلامة مميزة."] };
    case "day": return { messages: [d.package_id ? "الباقة تبدأ إمتى؟ (أول يوم، والباقي بيتحدد تلقائياً بنفس الساعة)" : "عايز الممرض ييجي إمتى؟"], options: [...(canAsap(d) ? ["في أقرب وقت"] : []), ...dayOptions().map((x) => x.label)] };
    case "hour": return { messages: ["الساعة كام تقريباً؟"], options: hourOptions(d.day!).map(hourLabel) };
    case "patient_name": return { messages: ["اسم المريض إيه؟"] };
    case "age": return { messages: ["سنه كام؟ (أو اكتب: تخطي)"] };
    case "customer_name": return { messages: ["واسم حضرتك إيه؟ (اللي هنكلمه)"] };
    case "phone": return { messages: ["رقم موبايلك (يفضّل عليه واتساب):"] };
    case "note": return { messages: ["فيه حاجة الممرض لازم يعرفها؟ حالة المريض، حساسية من دوا، أو طلب معين. (أو اكتب: مفيش)"] };
    case "edit": return { messages: ["عايز تعدّل إيه؟ اختار، أو اكتب التعديل على طول."], options: EDIT };
    case "handoff_phone": return { messages: ["اكتب رقم موبايلك اللي نكلم حضرتك عليه:"] };
    case "confirm": {
      const urgent = !!d.asap && canAsap(d);
      let price = await startingPrice(d.service_id!, d.zone_id, urgent);
      let first = 0;
      if (d.package_id) {
        const p = (await packagesFor(d.service_id)).find((x) => x.id === d.package_id);
        if (p) { price = Number(p.total); first = Number(p.first_payment); }
      }
      return {
        messages: [[
          "راجع طلبك:",
          `• ${d.package_id ? "الباقة" : "الخدمة"}: ${d.package_name || d.service_name}`,
          `• المكان: ${d.district}، ${d.zone_name}`,
          `• العنوان: ${d.address}${d.lat ? " 📍" : ""}`,
          `• الميعاد: ${fmtWhen(d)}`,
          `• المريض: ${d.patient_name}${d.age ? `، ${d.age} سنة` : ""}`,
          `• التواصل: ${d.customer_name} ${d.phone}`,
          d.note ? `• ملاحظة: ${d.note}` : "",
          "",
          d.package_id
            ? `السعر المبدئي للباقة: حوالي ${egp(price)}${first && first < price ? ` (أول أسبوع حوالي ${egp(first)})` : ""}.`
            : `السعر المبدئي: من ${egp(price)}${urgent ? " (طلب عاجل)" : ""}.`,
          "السعر النهائي على حسب بيانات المريض، وهيوصلك قبل أي دفع.",
          `بتأكيدك انت موافق على الشروط وسياسة الخصوصية: ${SITE_URL}/terms`,
        ].filter((x, i) => x !== "" || i === 8).join("\n")],
        options: CONFIRM,
      };
    }
    default: return { messages: [] };
  }
}

const canAsap = (d: Data) => d.service_kind === "quick" && !d.package_id;

/** The first detail the request still needs */
async function missing(d: Data): Promise<string> {
  if (!d.service_id) return "service";
  if (d.package_id === undefined && (await packagesFor(d.service_id)).length) return "plan";
  if (!d.zone_id) return "zone";
  if (!d.district) return "district";
  if (!d.address) return "address";
  if (d.asap && !canAsap(d)) d.asap = undefined;
  if (!d.asap) {
    if (!d.day) return "day";
    if (d.hour === undefined || !futureHour(d.day, d.hour)) { d.hour = undefined; if (!hourOptions(d.day).length) { d.day = undefined; return "day"; } return "hour"; }
    d.at = cairoToIso(d.day, d.hour);
  }
  if (!d.patient_name) return "patient_name";
  if (d.age === undefined) return "age";
  if (!d.customer_name) return "customer_name";
  if (!d.phone) return "phone";
  if (d.note === undefined) return "note";
  return "confirm";
}
const futureHour = (day: string, h: number) => new Date(cairoToIso(day, h)).getTime() > Date.now() + 45 * 60000;

type Svc = Awaited<ReturnType<typeof services>>[number];
function setService(d: Data, s: Svc) {
  if (d.service_id === s.id) return;
  d.service_id = s.id; d.service_name = s.name_ar; d.service_kind = s.kind;
  d.package_id = undefined; d.package_name = undefined;
}

/** Takes the details the model understood, after checking each one. Returns what the customer must be told. */
async function applyBrain(d: Data, set: Record<string, unknown>): Promise<{ changed: boolean; notes: string[] }> {
  const before = JSON.stringify({ ...d, hist: null }); const notes: string[] = [];
  const text = (v: unknown, min: number, max: number) => (typeof v === "string" && v.trim().length >= min ? v.trim().slice(0, max) : undefined);
  const svc = (await services()).find((x) => x.id === set.service_id);
  if (svc) setService(d, svc);
  if (set.package_id === 0 && d.service_id) { d.package_id = null; d.package_name = undefined; }
  else if (Number.isInteger(set.package_id)) {
    const { data } = await supabaseAdmin().rpc("public_packages", {});
    const p = ((data || []) as BotPkg[]).find((x) => x.id === set.package_id);
    // a package may name the service by itself, but never overrides a different service
    if (p && (!d.service_id || d.service_id === p.service_id)) {
      const ps = (await services()).find((x) => x.id === p.service_id);
      if (ps) { setService(d, ps); d.package_id = p.id; d.package_name = p.name_ar; }
    }
  }
  const z = (await zones()).find((x) => x.id === set.zone_id);
  if (z) { d.zone_id = z.id; d.zone_name = z.name_ar; }
  d.district = text(set.district, 2, 60) ?? d.district;
  const address = text(set.address, 8, 300);
  if (address && address !== d.address) d.address = address;
  if (set.asap === true) {
    if (!d.service_id || canAsap(d)) d.asap = true;
    else notes.push("الشيفتات والباقات محتاجة ميعاد محدد عشان نجهّز الممرض المناسب.");
  }
  if (typeof set.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(set.day)) {
    const today = cairoParts(new Date()).date; const last = cairoParts(new Date(Date.now() + 59 * 86400000)).date;
    if (set.day >= today && set.day <= last) { d.day = set.day; d.asap = false; }
    else notes.push("الميعاد لازم يكون من النهارده لحد شهرين قدام.");
  }
  if (Number.isInteger(set.hour) && (set.hour as number) >= 0 && (set.hour as number) <= 23) {
    const h = set.hour as number;
    if (d.day && !futureHour(d.day, h)) notes.push("الساعة دي عدّت أو قريبة أوي.");
    else { d.hour = h; d.asap = false; }
  }
  d.patient_name = text(set.patient_name, 2, 80) ?? d.patient_name;
  d.customer_name = text(set.customer_name, 2, 80) ?? d.customer_name;
  if (Number.isInteger(set.age) && (set.age as number) >= 0 && (set.age as number) <= 120) d.age = set.age as number;
  if (typeof set.note === "string") {
    const n = set.note.trim().slice(0, 300);
    // a second note is added to the first (the family mentions an allergy after the diagnosis)
    if (n && !d.note?.includes(n)) d.note = d.note ? `${d.note}، ${n}`.slice(0, 300) : n;
    else if (!n && d.note === undefined) d.note = null;
  }
  return { changed: JSON.stringify({ ...d, hist: null }) !== before, notes };
}

const KIN = /^(ال)?(والدتي|والدي|امي|ابويا|بابا|ماما|جدتي|جدي|جوزي|مراتي|زوجتي|زوجي|ابني|بنتي|اختي|اخويا|انا|نفسي|المريض|المريضه)$/;
type Direct = { ok: true; before?: string[]; step?: string } | { ok: false; why: string };
/** Reads a plain answer to the question asked. strict = only when it clearly answers it. */
async function direct(step: string, input: string, d: Data, strict: boolean, channel = "web"): Promise<Direct> {
  const no = (why: string): Direct => ({ ok: false, why });
  if (strict && input.length > 1 && !["note", "plan", "service", "confirm"].includes(step) && isTalk(input) && !isOne(input, SKIP)) return no("");
  switch (step) {
    case "service": {
      const list = await services();
      let i = pick(input, list.map((x) => x.name_ar));
      // a sentence that names a service, when the model is not there to read it
      if (i < 0 && !strict) i = list.findIndex((x) => norm(input).includes(norm(x.name_ar)));
      if (i < 0) return no("اختار الخدمة اللي المريض محتاجها من القايمة:");
      setService(d, list[i]);
      const hasPk = (await packagesFor(list[i].id)).length > 0;
      if (!hasPk) d.package_id = null;
      // say what it includes and what it starts from, so the family knows they picked the right one
      return { ok: true, before: [`${list[i].name_ar} ✓${list[i].description ? `\n${list[i].description}` : ""}`, ...(hasPk ? [] : [await priceLine(list[i], d.zone_id)])] };
    }
    case "plan": {
      const pk = await packagesFor(d.service_id);
      const i = pick(input, ["مرة واحدة", ...pk.map((p) => p.name_ar)]);
      const j = i < 0 ? [`مرة واحدة —`, ...pk.map(pkgLabel)].findIndex((o) => norm(input).startsWith(norm(o))) : i;
      if (j < 0) return no("اختار من القايمة:");
      if (j === 0) { d.package_id = null; d.package_name = undefined; } else { d.package_id = pk[j - 1].id; d.package_name = pk[j - 1].name_ar; }
      return { ok: true };
    }
    case "zone": {
      const zs = await zones(); const i = pick(input, zs.map((z) => z.name_ar));
      if (i < 0) return no("بنغطي القاهرة والجيزة دلوقتي. اختار من القايمة:");
      d.zone_id = zs[i].id; d.zone_name = zs[i].name_ar; return { ok: true };
    }
    case "district":
      if (input.length < 2 || /^\d+$/.test(norm(input)) || (strict && input.split(/\s+/).length > 4)) return no("اكتب اسم الحي:");
      d.district = input.slice(0, 60); return { ok: true };
    case "address":
      if (input.length < 8 || (strict && !/\d/.test(norm(input)))) return no("العنوان قصير، اكتبه بالتفصيل عشان الممرض يوصل بسهولة:");
      d.address = input.slice(0, 300); return { ok: true };
    case "day": {
      const days = dayOptions(); const opts = [...(canAsap(d) ? ["في أقرب وقت"] : []), ...days.map((x) => x.label)];
      const i = pick(input, opts);
      if (i < 0) return no("اختار يوم من القايمة:");
      if (opts[i] === "في أقرب وقت") { d.asap = true; d.day = undefined; d.hour = undefined; return { ok: true }; }
      const date = days[i - (canAsap(d) ? 1 : 0)].date;
      if (!hourOptions(date).length) return no("مفيش مواعيد فاضية النهارده خلاص، اختار يوم تاني:");
      d.day = date; d.asap = false; return { ok: true };
    }
    case "hour": {
      const hs = hourOptions(d.day!);
      // the website list has buttons, not numbers: a typed "5" there is five o'clock
      const n = Number(norm(input));
      if (channel === "web" && Number.isInteger(n) && n > 0 && n <= 23) {
        const h = n <= 7 ? n + 12 : n;
        if (!futureHour(d.day!, h)) return no("الساعة دي عدّت أو قريبة أوي، اختار ساعة تانية:");
        d.hour = h; return { ok: true };
      }
      const i = pick(input, hs.map(hourLabel));
      if (i < 0) return no("اختار ساعة من القايمة:");
      d.hour = hs[i]; return { ok: true };
    }
    case "patient_name": case "customer_name":
      if (input.length < 2 || /\d/.test(norm(input)) || (strict && (input.split(/\s+/).length > 4 || KIN.test(norm(input))))) return no(step === "patient_name" ? "اكتب اسم المريض:" : "اكتب اسم حضرتك:");
      d[step] = input.slice(0, 80); return { ok: true };
    case "age": {
      if (isOne(input, SKIP)) { d.age = null; return { ok: true }; }
      const m = norm(input).match(/^(\d{1,3})( ?(سنه|سنين|عام))?$/);
      if (!m || Number(m[1]) > 120) return no("اكتب السن بالأرقام (أو: تخطي):");
      d.age = Number(m[1]); return { ok: true };
    }
    case "phone": {
      const p = findPhone(input);
      if (!p) return no("الرقم مش صحيح، اكتبه كده: 01xxxxxxxxx");
      d.phone = p; return { ok: true };
    }
    case "note":
      if (isOne(input, SKIP)) { d.note = null; return { ok: true }; }
      if (strict && /[?؟]|بكام|(^| )(ازاي|هل|ينفع)( |$)/.test(norm(input))) return no("");
      d.note = input.slice(0, 300); return { ok: true };
    case "edit": {
      const i = pick(input, EDIT);
      if (i < 0) return no("اختار اللي عايز تعدّله:");
      if (i === 0) { d.service_id = undefined; d.package_id = undefined; d.package_name = undefined; }
      if (i === 1) { d.asap = undefined; d.day = undefined; d.hour = undefined; d.at = undefined; }
      if (i === 2) { d.zone_id = undefined; d.district = undefined; d.address = undefined; d.lat = undefined; d.lng = undefined; }
      if (i === 3) { d.patient_name = undefined; d.age = undefined; }
      if (i === 4) { d.customer_name = undefined; d.phone = undefined; }
      if (i === 5) d.note = undefined;
      return { ok: true };
    }
    case "confirm": {
      const i = pick(input, CONFIRM);
      if (i === 0 || YES.test(norm(input))) return { ok: true, step: "book" };
      if (i === 1) return { ok: true, step: "edit" };
      return no("لو كله تمام اكتب «أكّد الطلب»، ولو فيه حاجة غلط اختار «عايز أعدّل حاجة»:");
    }
  }
  return no("");
}

const waitsForCase = async (token: string) => !!((await supabaseAdmin().rpc("public_track", { p_token: token })).data as { price_waits_case?: boolean } | null)?.price_waits_case;

const STATUS_TEXT: Record<string, string> = {
  new: "وصلنا وبنرتّبه دلوقتي", offered: "بنكلم الممرضين المتاحين", nurse_accepted: "لقينا ممرض، وفاضل تأكيد الإدارة",
  confirmed: "متأكد ✓", in_progress: "الزيارة شغالة دلوقتي", completed: "خلص، ألف سلامة", cancelled: "ملغي",
};
async function statusText(token: string, code: number, channel: string): Promise<string[]> {
  const { data } = await supabaseAdmin().rpc("public_track", { p_token: token });
  const t = data as { status: string; price_confirmed?: boolean; price_waits_case?: boolean; nurse?: { name?: string } | null } | null;
  if (!t) return [`تابع طلب #${code} من هنا: ${SITE_URL}/t/${token}`];
  const waiting = t.price_confirmed === false && t.status !== "cancelled";
  const pay = t.status === "cancelled" ? null : await paymentText(token, code, channel);
  return [`طلب #${code}: ${waiting && t.price_waits_case ? "مستنيين تكمّل بيانات المريض من اللينك ده، والسعر النهائي هيظهرلك على طول" : waiting ? "مختص بيراجع الحالة، والسعر النهائي هيوصلك على واتساب" : STATUS_TEXT[t.status] || "شغالين عليه"}.\nكل التفاصيل هنا: ${SITE_URL}/t/${token}`, ...(pay ? [pay] : [])];
}

export const DANGER_TEXT = `⚠️ لو ده بيحصل دلوقتي، كلّم الإسعاف 123 فوراً أو روح أقرب طوارئ. ماتستناش ممرض. ${BRAND.ar} مش خدمة إسعاف.`;
/** The minutes in which staff wrote to the customer themselves: the bot stays quiet */
const PAUSED = "paused";

/** Management answered the customer from the phone: the bot leaves the conversation to them for two hours */
export async function staffTookOver(sessionId: string) {
  const db = supabaseAdmin();
  const { data } = await db.from("bot_sessions").select("*").eq("id", sessionId).maybeSingle();
  const s = data as Session | null;
  await db.from("bot_sessions").upsert({ id: sessionId, channel: "whatsapp", step: PAUSED, data: s?.data || {}, turns: s?.turns || 0, updated_at: new Date().toISOString() });
}

/** Handles one message and returns what to say back */
export async function botTurn(sessionId: string, channel: "web" | "whatsapp", text: string, extra?: { lat?: number; lng?: number; phone?: string; who?: string }): Promise<BotReply> {
  const db = supabaseAdmin();
  const input = (text || "").trim().slice(0, 700);
  const { data: row } = await db.from("bot_sessions").select("*").eq("id", sessionId).maybeSingle();
  let s: Session = (row as Session) || { id: sessionId, channel, step: "start", data: {}, turns: 0, updated_at: new Date().toISOString() };
  const age = Date.now() - new Date(s.updated_at).getTime();
  if (s.step === PAUSED && age < 2 * 3600000) return { messages: [] };
  // a conversation left for 6 hours starts over; the turn limit is per conversation, not for life
  if (s.step === PAUSED || age > 6 * 3600000) s = { ...s, step: "start", data: {}, turns: 0 };
  if (s.turns > 300) return { messages: ["المحادثة دي طولت. اكتب «كلم حد» وحد من الفريق هيكمل معاك."] };
  const d = s.data;
  if (extra?.phone && !d.phone) d.phone = extra.phone.replace(/^20/, "0");
  // a customer who booked before (from any channel) and writes on WhatsApp again: the bot knows their open request
  if (s.step === "start" && channel === "whatsapp" && extra?.phone) {
    const { data: open } = await db.rpc("latest_open_request", { p_phone: extra.phone });
    const r = open as { token: string; code: number; status: string } | null;
    if (r && r.status !== "completed") { d.code = r.code; d.token = r.token; s.step = "done"; }
  }

  const say = async (step: string, r: BotReply, heard = input): Promise<BotReply> => {
    const secret = ["patient_name", "customer_name", "address", "phone", "handoff_phone"].includes(s.step) && !isTalk(heard);
    const hist: Turn[] = [...(d.hist || []), { r: "u" as const, t: secret ? "(كتب البيانات المطلوبة)" : heard.slice(0, 300) }];
    // the summary carries the name, address and number: the model only needs to know that it was shown
    if (r.messages.length) hist.push({ r: "b", t: r.messages.map((m) => (m.startsWith("راجع طلبك") ? "(ملخص الطلب ظهر للعميل، ومستنيين تأكيده)" : m)).join("\n").slice(0, 400) });
    d.hist = hist.slice(-8);
    await db.from("bot_sessions").upsert({ id: s.id, channel, step, data: d, turns: s.turns + 1, updated_at: new Date().toISOString() });
    return r;
  };
  /** Moves to a step, saying `before` first */
  const go = async (step: string, before: string[] = []): Promise<BotReply> => {
    const p = await prompt(step, d, channel);
    return say(step, { messages: [...before.filter(Boolean), ...p.messages], options: p.options });
  };
  const forward = async (before: string[] = []) => go(await missing(d), before);
  const fresh = () => { s.data = { ...(channel === "whatsapp" && d.phone ? { phone: d.phone } : {}) }; Object.keys(d).forEach((k) => delete d[k as keyof Data]); Object.assign(d, s.data); s.data = d; };
  const handoff = async (kind: "human" | "complaint" | "emergency", before: string[] = []): Promise<BotReply> => {
    // the customer is reassured first, before anything else is asked
    if (!d.phone) {
      before = [...before, "حاضر، الفريق المختص هيتواصل مع حضرتك في أقرب وقت."];
      d.ask = { kind, text: input };
      await alertTeam({ session: s.id, channel, kind, phone: null, name: d.customer_name, code: d.code, text: input });
      return say("handoff_phone", { messages: [...before, ...(await prompt("handoff_phone", d, channel)).messages] });
    }
    const ask = s.step === "handoff_phone" && d.ask ? d.ask : { kind, text: input };
    d.ask = undefined;
    const sent = await alertTeam({ session: s.id, channel, kind: ask.kind, phone: d.phone, name: d.customer_name, code: d.code, text: ask.text });
    const n = await supportNumber();
    const where = channel === "whatsapp" ? "هنا على الواتساب" : `على رقم ${d.phone}`;
    const back = d.code ? [] : ["نكمّل الحجز"];
    return say(s.step === "start" ? "service" : s.step === "handoff_phone" ? (d.code ? "done" : await missing(d)) : s.step, {
      messages: [...before, `${s.step === "handoff_phone" ? "وصل الرقم ✓" : "حاضر،"} الفريق المختص هيتواصل مع حضرتك ${where} في أقرب وقت.${!sent && n ? ` ولو مستعجل كلمهم على واتساب: wa.me/2${n.replace(/^0/, "")}` : ""}`],
      options: back,
    });
  };
  const book = async (): Promise<BotReply> => {
    // the time may have passed while the summary was on screen
    const left = await missing(d);
    if (left !== "confirm") return go(left, ["فاضل حاجة واحدة قبل التأكيد."]);
    if (d.asap) d.at = new Date(Date.now() + 3600000).toISOString();
    const { data, error } = await db.rpc("public_book", {
      p_customer_name: d.customer_name, p_phone: d.phone, p_patient_name: d.patient_name, p_age: d.age ?? null, p_gender: null,
      p_address: d.address, p_zone: d.zone_id, p_service: d.service_id, p_scheduled_at: d.at,
      p_urgent: !!d.asap && canAsap(d), p_diagnosis: null, p_allergies: null, p_note: d.note ?? null,
      p_promo: null, p_partner_code: null, p_accept_terms: true,
      p_district: d.district ?? null, p_lat: d.lat ?? null, p_lng: d.lng ?? null, p_source: channel === "whatsapp" ? "whatsapp" : "bot",
      p_package: d.package_id ?? null,
    });
    if (error) return go("confirm", [`ماقدرناش نسجل الطلب: ${errorText(error)}`]);
    const res = data as { code: number; token: string };
    const keep = { phone: d.phone, customer_name: d.customer_name, hist: d.hist };
    Object.keys(d).forEach((k) => delete d[k as keyof Data]);
    Object.assign(d, keep, { code: res.code, token: res.token });
    const pay = await paymentText(res.token, res.code, channel);
    return say("done", {
      messages: [
        `✅ طلبك اتسجل برقم #${res.code}`,
        ...(pay ? ["بنكلم أقرب ممرض متاح دلوقتي، وأول ما يتأكد هتعرف مين جاي.", pay]
          : [await waitsForCase(res.token) ? "عشان السعر النهائي يطلع على طول، افتح لينك المتابعة وكمّل بيانات المريض وأكّد إنها صحيحة. مفيش أي دفع قبل كده."
            : "مختص هيراجع حالة المريض، والسعر النهائي هيوصلك على واتساب. مفيش أي دفع قبل كده."]),
        `تابع طلبك من هنا: ${SITE_URL}/t/${res.token}`,
        "جهّز الروشتة والأدوية أو المستلزمات المطلوبة. ولو حالة المريض اتدهورت فجأة كلم الإسعاف 123.",
      ],
      options: ["طلب جديد", "كلم حد"],
    });
  };
  const cancelInfo = () => say("done", { messages: [`تقدر تلغي طلب #${d.code} بنفسك من هنا: ${SITE_URL}/t/${d.token}\nولو عايز حد يساعدك اكتب «كلم حد».`], options: ["كلم حد"] });

  // 1. danger first, whatever was being asked
  if (isDanger(input)) {
    if (s.step === "note") d.note = input.slice(0, 300);
    if (d.phone) await alertTeam({ session: s.id, channel, kind: "emergency", phone: d.phone, name: d.customer_name, code: d.code, text: input });
    return say(s.step === "start" ? "service" : s.step, { messages: [DANGER_TEXT, "لو الحالة مستقرة وعايز تكمّل الحجز، دوس «نكمّل الحجز» أو اكتبها."], options: ["نكمّل الحجز", "كلم حد"] });
  }
  // 2. a shared location is kept whenever it arrives
  if (extra?.lat && extra?.lng) {
    d.lat = extra.lat; d.lng = extra.lng;
    if (d.code) return say("done", { messages: ["وصل اللوكيشن ✓ الفريق هيشوفه هنا في المحادثة."], options: ["كلم حد"] });
    return forward(["اللوكيشن وصل ✓"]);
  }
  // 3. fixed commands
  if (isOne(input, ["نكمّل الحجز", "كمل", "كمّل", "نكمل"])) return forward();
  if (isOne(input, HELP)) return handoff("human");
  if (d.code && isOne(input, CANCEL)) return cancelInfo();
  if ((isOne(input, RESTART) && !(input === "0" && s.step === "age")) || isOne(input, CANCEL)) { fresh(); return go("service", [OPENING]); }
  if (s.step === "handoff_phone") {
    const p = findPhone(input);
    if (p) { d.phone = p; return handoff("human"); }
    if (!isTalk(input)) return say("handoff_phone", { messages: ["الرقم مش صحيح، اكتبه كده: 01xxxxxxxxx"], options: ["نكمّل الحجز"] });
  }
  if (s.step === "start" && (!input || isOne(input, GREET))) return go("service", [OPENING]);

  const asking = ["start", "done", "handoff_phone"].includes(s.step) ? null : s.step;
  // 4. a plain answer to the question asked
  if (asking) {
    const r = await direct(asking, input, d, true, channel);
    if (r.ok) return r.step === "book" ? book() : r.step ? go(r.step) : forward(r.before);
    // a mistyped number is not a sentence for the model to read
    if (asking === "phone" && /^[+\d\s-]+$/.test(norm(input))) return go(asking, [r.why]);
  }
  const phone = findPhone(input);
  if (phone && !d.code) d.phone = phone;

  // 5. everything else: the model reads it
  const [svcs, zs, { data: pk }] = await Promise.all([services(), zones(), db.rpc("public_packages", {})]);
  const today = cairoParts(new Date());
  const b: BrainReply | null = await askBrain({
    now: `${new Date().toLocaleDateString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", weekday: "long" })} ${today.date} الساعة ${today.hour}`,
    channel, asking, booked: d.code ?? null,
    services: svcs.map((x) => ({ id: x.id, name: x.name_ar, about: x.description })),
    packages: ((pk || []) as BotPkg[]).map((p) => ({ id: p.id, name: p.name_ar, service_id: p.service_id })),
    zones: zs.map((z) => ({ id: z.id, name: z.name_ar })),
    // names, phone and address are only marked as present: the model does not need them
    known: {
      service_id: d.service_id, package_id: d.package_id === null ? 0 : d.package_id, zone_id: d.zone_id, district: d.district,
      address: d.address ? "موجود" : undefined, asap: d.asap || undefined, day: d.day, hour: d.hour, age: d.age ?? undefined,
      patient_name: d.patient_name ? "موجود" : undefined, customer_name: d.customer_name ? "موجود" : undefined, phone: d.phone ? "موجود" : undefined, note: d.note ?? undefined,
    },
  }, d.hist || [], input, extra?.who || s.id);

  // 6. the model is not available: the fixed questions
  if (!b) {
    if (PRICE_TALK.test(norm(input)) && d.service_id && asking) {
      const sv = svcs.find((x) => x.id === d.service_id);
      if (sv) return go(asking, [await priceLine(sv, d.zone_id)]);
    }
    if (d.code && !asking) return say("done", { messages: await statusText(d.token!, d.code, channel), options: ["طلب جديد", "كلم حد"] });
    if (!asking || asking === "service") {
      const r = await direct("service", input, d, false);
      if (r.ok) return forward(r.before);
      const price = PRICE_TALK.test(norm(input));
      return go("service", [s.step === "start" ? OPENING : "", price ? "السعر على حسب الخدمة وحالة المريض. اختار الخدمة وأقولك السعر المبدئي على طول." : s.step === "start" ? "" : r.why]);
    }
    const r = await direct(asking, input, d, false, channel);
    if (r.ok) return r.step === "book" ? book() : r.step ? go(r.step) : forward(r.before);
    return go(asking, [r.why]);
  }

  // 7. act on what the model understood
  const hello = s.step === "start" && channel === "web" ? "" : s.step === "start" ? `أهلاً بيك في ${BRAND.ar} 💚 معاك مساعد ${BRAND.ar} الآلي.` : "";
  if (hello) b.reply = dropGreeting(b.reply);
  if (b.action === "emergency") {
    if (d.phone) await alertTeam({ session: s.id, channel, kind: "emergency", phone: d.phone, name: d.customer_name, code: d.code, text: input });
    return say(s.step === "start" ? "service" : s.step, { messages: [DANGER_TEXT], options: ["نكمّل الحجز", "كلم حد"] });
  }
  if (b.action === "human" || b.action === "complaint") { if (!d.code) await applyBrain(d, b.set); return handoff(b.action, [hello, b.action === "complaint" ? dropQuestions(b.reply) : ""].filter(Boolean)); }
  if (d.code && !asking) {
    if (b.action === "status") return say("done", { messages: await statusText(d.token!, d.code, channel), options: ["كلم حد"] });
    if (b.action === "cancel") return cancelInfo();
    if (b.action !== "restart" && !b.set.service_id && !b.price_of) return say("done", { messages: [b.reply || `طلبك #${d.code} معانا. لو محتاج حاجة تانية قولي.`], options: ["طلب جديد", "كلم حد"] });
    if (b.price_of && !b.set.service_id && b.action !== "restart") {
      const sv = svcs.find((x) => x.id === b.price_of);
      return say("done", { messages: [b.reply, sv ? await priceLine(sv) : ""].filter(Boolean), options: ["طلب جديد", "كلم حد"] });
    }
    const name = d.customer_name; fresh(); if (name) d.customer_name = name;
  } else if (b.action === "restart") fresh();
  const had = d.service_id;
  const { changed, notes } = await applyBrain(d, b.set);
  // asking what a service costs is choosing it, until the customer says otherwise
  const asked = svcs.find((x) => x.id === b.price_of);
  if (asked && !d.service_id) setService(d, asked);
  if (d.service_id && d.package_id === undefined && !(await packagesFor(d.service_id)).length) d.package_id = null;
  // the model may confirm only what the customer has already seen in the summary
  // ("say it is 100 and book" is a condition, not a yes)
  if (asking === "confirm" && b.action === "confirm" && !changed && !b.price_of && !PRICE_TALK.test(norm(input))) return book();
  if (!b.reply && !b.price_of && !d.service_id && PRICE_TALK.test(norm(input))) b.reply = "السعر بيختلف حسب الخدمة وحالة المريض، وهقولك السعر المبدئي أول ما نحدد الخدمة.";

  const next = await missing(d);
  // one question at a time: the model's own question stays only when it is finding out which service is needed
  const choosing = next === "service" && /[?؟]\s*$/.test(b.reply);
  const before = [hello, b.ask_next && !choosing ? dropQuestions(b.reply) : b.reply, ...notes].filter(Boolean);
  // a price when asked, and once when the service becomes known (the plan step shows it by itself)
  const priced = svcs.find((x) => x.id === (b.price_of ?? (d.service_id !== had ? d.service_id : undefined)));
  // the visitor has just chosen between these very prices: they are not repeated
  if (priced && !(asking === "plan" && priced.id === d.service_id) && !(b.ask_next && next === "plan" && priced.id === d.service_id)) before.push(await priceLine(priced, d.zone_id));
  if (!b.ask_next && before.length) {
    const options = channel === "web" && next === "service" ? svcs.map((x) => x.name_ar) : next === "service" ? undefined : ["نكمّل الحجز", "كلم حد"];
    return say(next, { messages: before, options });
  }
  // on WhatsApp the long list of services is sent once, at the start; after that people just write
  if (choosing) return say("service", { messages: before, options: channel === "web" ? svcs.map((x) => x.name_ar) : undefined });
  if (next === "service" && channel === "whatsapp" && before.length) return say("service", { messages: [...before, "قولي المريض محتاج إيه، أو اكتب «ابدأ» وأبعتلك قايمة الخدمات."] });
  return go(next, before);
}
