import "server-only";
import { errorText } from "@/lib/format";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { SITE_URL } from "@/lib/site";

/**
 * Qareeb booking bot. One conversation engine for every channel (website chat now, WhatsApp later).
 * It asks the same questions as the booking form, then books through public_book, so a bot request
 * is exactly like a website request: it goes to the nearest available nurses and to management.
 */

export type BotReply = { messages: string[]; options?: string[] };
type Data = {
  service_id?: number; service_name?: string; service_kind?: string;
  zone_id?: number; zone_name?: string; district?: string; address?: string; lat?: number; lng?: number;
  asap?: boolean; day?: string; at?: string;
  patient_name?: string; age?: number | null; customer_name?: string; phone?: string; note?: string | null;
  code?: number; token?: string;
  package_id?: number | null; package_name?: string;
};
type Session = { id: string; channel: string; step: string; data: Data; turns: number; updated_at: string };

const RESTART = ["0", "ابدأ", "ابدا", "من الأول", "من الاول", "ابدأ من الأول", "إلغاء", "الغاء", "start", "restart"];
const HELP = ["مساعدة", "كلم حد", "عايز أكلم حد", "عايز اكلم حد", "help"];
const SKIP = ["تخطي", "مفيش", "لا", "لأ", "-"];
const DAY_LABELS = ["النهارده", "بكرة", "بعد بكرة"];
const HOURS = [9, 11, 13, 15, 17, 19, 21];

const norm = (s: string) => s.trim().replace(/[إأآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
const isOne = (input: string, list: string[]) => list.some((w) => norm(w) === norm(input));

type PayInfo = { required: boolean; deposit_due: number; deposit_left: number; left: number; status: string;
  instapay: string | null; wallet: string | null; account_name: string | null };

/** How much to transfer now and where; null when nothing is due before the visit */
export async function paymentText(token: string, code: number, channel: string): Promise<string | null> {
  const { data } = await supabaseAdmin().rpc("public_track", { p_token: token });
  const t = data as { payment?: PayInfo; sessions?: number; price_confirmed?: boolean } | null;
  const p = t?.payment;
  // the final price is set by management after reviewing the case; nothing is asked for before that
  if (t?.price_confirmed === false) return null;
  if (!p || !p.required || Number(p.deposit_left) <= 0 || p.status === "waived") return null;
  const what = Number(t?.sessions) > 1 ? (Number(p.deposit_left) >= Number(p.left) ? "قيمة الباقة" : "أول أسبوع من الباقة")
    : Number(p.deposit_left) >= Number(p.left) ? "المبلغ" : "العربون";
  const L = [`💳 عشان الحجز يتأكد والممرض يتحرك، حوّل ${what} ${Number(p.deposit_left)} ج` +
    (Number(p.left) > Number(p.deposit_left) ? ` (أو المبلغ كامل ${Number(p.left)} ج)` : "") + "."];
  if (p.instapay) L.push(`إنستاباي: ${p.instapay}`);
  if (p.wallet) L.push(`محفظة: ${p.wallet}`);
  // the transfer details are not filled in on the prices page yet: never leave the customer with an empty line
  if (!p.instapay && !p.wallet) { L.push("بيانات التحويل هتوصلك من فريق قريب في رسالة حالاً."); return L.join("\n"); }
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
  const part = options.findIndex((o) => t.length >= 3 && norm(o).includes(t));
  return part;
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

/** What the bot says when it arrives at a step */
async function prompt(step: string, d: Data, channel: string): Promise<BotReply> {
  switch (step) {
    case "service": {
      const list = await services();
      return { messages: ["أهلاً بيك في قريب 💚 هنحجزلك ممرض لحد البيت في دقيقتين.", "محتاج خدمة إيه؟"], options: list.map((s) => s.name_ar) };
    }
    case "plan": {
      const pk = await packagesFor(d.service_id);
      const { data } = await supabaseAdmin().rpc("public_quote", { p_service: d.service_id, p_zone: d.zone_id ?? null, p_urgent: false });
      const one = Number((data as { price: number }[] | null)?.[0]?.price ?? 0);
      return { messages: [`محتاجها مرة واحدة ولا كذا يوم؟ الباقات أوفر.`, "الأسعار دي مبدئية، والسعر النهائي بيتحدد على حسب حالة المريض."], options: [`مرة واحدة — من ${one.toLocaleString("en-US")} ج`, ...pk.map(pkgLabel)] };
    }
    case "zone": return { messages: ["المريض في أنهي محافظة؟"], options: (await zones()).map((z) => z.name_ar) };
    case "district": return { messages: ["في أنهي حي أو منطقة؟ (مثلاً: مدينة نصر، المعادي، الدقي)"] };
    case "address": return { messages: [channel === "whatsapp"
      ? "اكتب العنوان بالتفصيل: الشارع، رقم العمارة، الدور، الشقة، وعلامة مميزة. ولو تقدر ابعت اللوكيشن 📍 كمان."
      : "اكتب العنوان بالتفصيل: الشارع، رقم العمارة، الدور، الشقة، وعلامة مميزة."] };
    case "day": return { messages: [d.package_id ? "الباقة تبدأ إمتى؟ (أول يوم، والباقي بيتحدد تلقائياً بنفس الساعة)" : "عايز الممرض ييجي إمتى؟"], options: [...(d.service_kind === "quick" && !d.package_id ? ["في أقرب وقت"] : []), ...dayOptions().map((x) => x.label)] };
    case "hour": return { messages: ["الساعة كام تقريباً؟"], options: hourOptions(d.day!).map(hourLabel) };
    case "patient_name": return { messages: ["اسم المريض إيه؟"] };
    case "age": return { messages: ["سنه كام؟ (أو اكتب: تخطي)"] };
    case "customer_name": return { messages: ["واسم حضرتك إيه؟ (اللي هنكلمه)"] };
    case "phone": return d.phone && channel === "whatsapp"
      ? { messages: [`هنكلمك على الرقم ده ${d.phone}؟`], options: ["أيوه، نفس الرقم", "لأ، رقم تاني"] }
      : { messages: ["رقم موبايلك (يفضّل عليه واتساب):"] };
    case "note": return { messages: ["فيه حاجة الممرض لازم يعرفها؟ حالة المريض، حساسية من دوا، أو ملاحظة على العنوان. (أو اكتب: مفيش)"] };
    case "confirm": {
      const urgent = !!d.asap && d.service_kind === "quick" && !d.package_id;
      const { data } = await supabaseAdmin().rpc("public_quote", { p_service: d.service_id, p_zone: d.zone_id, p_urgent: urgent });
      let price = Number((data as { price: number }[] | null)?.[0]?.price ?? 0);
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
            ? `السعر المبدئي للباقة: حوالي ${price.toLocaleString("en-US")} ج (أول أسبوع حوالي ${first.toLocaleString("en-US")} ج).`
            : `السعر المبدئي: من ${price.toLocaleString("en-US")} ج${urgent ? " (طلب عاجل)" : ""}.`,
          "السعر النهائي بيتحدد بعد ما مختص يراجع حالة المريض، وهيوصلك على واتساب قبل أي دفع.",
          `بتأكيدك انت موافق على الشروط وسياسة الخصوصية: ${SITE_URL}/terms`,
        ].filter((x) => x !== "").join("\n")],
        options: ["أكّد الطلب", "ابدأ من الأول"],
      };
    }
    default: return { messages: [] };
  }
}

const ORDER = ["service", "plan", "zone", "district", "address", "day", "hour", "patient_name", "age", "customer_name", "phone", "note", "confirm"];

/** Handles one message and returns what to say back */
export async function botTurn(sessionId: string, channel: "web" | "whatsapp", text: string, extra?: { lat?: number; lng?: number; phone?: string }): Promise<BotReply> {
  const db = supabaseAdmin();
  const input = (text || "").trim().slice(0, 500);
  const { data: row } = await db.from("bot_sessions").select("*").eq("id", sessionId).maybeSingle();
  let s: Session = (row as Session) || { id: sessionId, channel, step: "start", data: {}, turns: 0, updated_at: new Date().toISOString() };
  // a conversation left for 6 hours starts over
  if (row && Date.now() - new Date(s.updated_at).getTime() > 6 * 3600000) s = { ...s, step: "start", data: {} };
  if (s.turns > 300) return { messages: ["المحادثة دي طولت. كلمنا على الواتساب وهنساعدك."] };
  if (extra?.phone && !s.data.phone) s.data.phone = extra.phone.replace(/^20/, "0");

  const save = (step: string) => db.from("bot_sessions").upsert({ id: s.id, channel, step, data: s.data, turns: s.turns + 1, updated_at: new Date().toISOString() });
  const go = async (step: string, before: string[] = []): Promise<BotReply> => {
    await save(step);
    const p = await prompt(step, s.data, channel);
    return { messages: [...before, ...p.messages], options: p.options };
  };
  const again = async (why: string) => { const p = await prompt(s.step, s.data, channel); await save(s.step); return { messages: [why, ...p.messages], options: p.options }; };
  const afterPlan = async (before: string[]) => {
    const zs = await zones();
    if (zs.length === 1) { s.data.zone_id = zs[0].id; s.data.zone_name = zs[0].name_ar; return go("district", before); }
    return go("zone", before);
  };
  const next = (after: string, before: string[] = []) => {
    return go(ORDER[ORDER.indexOf(after) + 1] ?? "confirm", before);
  };

  if (isOne(input, HELP)) {
    const n = await supportNumber();
    return { messages: [n ? `تقدر تكلم فريق قريب على واتساب: wa.me/2${n.replace(/^0/, "")}` : "فريق قريب هيكلمك. ولو الحالة طارئة كلم الإسعاف 123 فوراً."], options: ["ابدأ من الأول"] };
  }
  if (s.step === "done" && !isOne(input, RESTART) && input) {
    // a message after booking: remind them of their request, offer a new one
    await save("done_menu");
    return { messages: [`طلبك #${s.data.code ?? ""} وصلنا. تتابعه من هنا: ${SITE_URL}/t/${s.data.token ?? ""}`], options: ["طلب جديد", "كلم حد"] };
  }
  if (s.step === "start" || s.step === "done" || isOne(input, RESTART)) {
    s.data = s.data.phone ? { phone: s.data.phone } : {};
    return go("service");
  }
  if (s.step === "done_menu") {
    if (pick(input, ["طلب جديد"]) === 0) { s.data = s.data.phone ? { phone: s.data.phone } : {}; return go("service"); }
    return { messages: ["اكتب «طلب جديد» أو «كلم حد»."], options: ["طلب جديد", "كلم حد"] };
  }

  switch (s.step) {
    case "service": {
      const list = await services();
      let i = pick(input, list.map((x) => x.name_ar));
      // a sentence that names a service ("عايز أعرف سعر غيار جروح في البيت")
      if (i < 0) i = list.findIndex((x) => norm(input).includes(norm(x.name_ar)));
      if (i < 0) {
        const t = norm(input);
        const again = async (why: string) => { await save("service"); return { messages: [why], options: list.map((x) => x.name_ar) }; };
        if (/سعر|بكام|اسعار|تكلف|تمن/.test(t)) return again("السعر على حسب الخدمة وحالة المريض 💚 اختار الخدمة، وأقولك السعر المبدئي قبل ما تأكد أي حاجة:");
        if (/مستشفي|خروج|خارج|عمليه/.test(t)) return again("ألف سلامة عليه 💚 اختار الخدمة اللي الطبيب كاتبها (حقن، غيار، شيفت…). ولو مش متأكد اكتب «كلم حد» ومختص هيكلمك:");
        if (/ممرض|ممرضه|منطقه|في /.test(t)) return again("بنغطي القاهرة والجيزة 💚 اختار الخدمة اللي المريض محتاجها:");
        return again("اختار الخدمة اللي محتاجها من القايمة:");
      }
      s.data = { ...s.data, service_id: list[i].id, service_name: list[i].name_ar, service_kind: list[i].kind, package_id: null, package_name: undefined };
      // say what the service includes, so the family knows they picked the right one
      const picked = [`تمام: ${list[i].name_ar} ✓${list[i].description ? `\n${list[i].description}` : ""}`];
      if ((await packagesFor(list[i].id)).length) return go("plan", picked);
      return afterPlan(picked);
    }
    case "plan": {
      const pk = await packagesFor(s.data.service_id);
      const i = pick(input, ["مرة واحدة", ...pk.map(pkgLabel)]);
      const j = i < 0 ? pick(input, ["مرة واحدة", ...pk.map((p) => p.name_ar)]) : i;
      if (j < 0) return again("اختار رقم من القايمة:");
      if (j === 0) { s.data.package_id = null; return afterPlan(["تمام: مرة واحدة ✓"]); }
      s.data.package_id = pk[j - 1].id; s.data.package_name = pk[j - 1].name_ar;
      return afterPlan([`تمام: ${pk[j - 1].name_ar} ✓`]);
    }
    case "zone": {
      const zs = await zones();
      const i = pick(input, zs.map((z) => z.name_ar));
      if (i < 0) return again("اختار من القايمة:");
      s.data.zone_id = zs[i].id; s.data.zone_name = zs[i].name_ar;
      return next("zone");
    }
    case "district":
      if (input.length < 2) return again("اكتب اسم الحي:");
      s.data.district = input.slice(0, 60);
      return next("district");
    case "address":
      if (extra?.lat && extra?.lng) { s.data.lat = extra.lat; s.data.lng = extra.lng; if (s.data.address) return next("address", ["اللوكيشن وصل ✓"]); return again("اللوكيشن وصل ✓ اكتب كمان رقم العمارة والدور والشقة:"); }
      if (input.length < 8) return again("العنوان قصير، اكتبه بالتفصيل عشان الممرض يوصل بسهولة:");
      s.data.address = input.slice(0, 300);
      return next("address");
    case "day": {
      const days = dayOptions();
      const asapOk = s.data.service_kind === "quick" && !s.data.package_id;
      const opts = [...(asapOk ? ["في أقرب وقت"] : []), ...days.map((x) => x.label)];
      const i = pick(input, opts);
      if (i < 0) return again("اختار يوم من القايمة:");
      if (opts[i] === "في أقرب وقت") { s.data.asap = true; s.data.at = new Date(Date.now() + 3600000).toISOString(); return go("patient_name"); }
      s.data.asap = false; s.data.day = days[i - (asapOk ? 1 : 0)].date;
      if (hourOptions(s.data.day).length === 0) return again("مفيش مواعيد فاضية النهارده خلاص، اختار يوم تاني:");
      return go("hour");
    }
    case "hour": {
      const hs = hourOptions(s.data.day!);
      const i = pick(input, hs.map(hourLabel));
      if (i < 0) return again("اختار ساعة من القايمة:");
      s.data.at = cairoToIso(s.data.day!, hs[i]);
      return go("patient_name");
    }
    case "patient_name":
      if (input.length < 2) return again("اكتب اسم المريض:");
      s.data.patient_name = input.slice(0, 80);
      return next("patient_name");
    case "age": {
      if (isOne(input, SKIP)) { s.data.age = null; return next("age"); }
      const a = Number(norm(input).replace(/[^0-9]/g, ""));
      if (!a || a > 120) return again("اكتب السن بالأرقام (أو: تخطي):");
      s.data.age = a; return next("age");
    }
    case "customer_name":
      if (input.length < 2) return again("اكتب اسمك:");
      s.data.customer_name = input.slice(0, 80);
      return next("customer_name");
    case "phone": {
      if (s.data.phone && channel === "whatsapp" && pick(input, ["أيوه، نفس الرقم", "لأ، رقم تاني"]) === 0) return next("phone");
      if (channel === "whatsapp" && pick(input, ["أيوه، نفس الرقم", "لأ، رقم تاني"]) === 1) { s.data.phone = undefined; return again("اكتب الرقم:"); }
      const p = norm(input).replace(/[^0-9]/g, "").replace(/^20/, "0");
      if (!/^01[0125][0-9]{8}$/.test(p)) return again("الرقم مش صحيح، اكتبه كده: 01xxxxxxxxx");
      s.data.phone = p; return next("phone");
    }
    case "note":
      s.data.note = isOne(input, SKIP) ? null : input.slice(0, 300);
      return next("note");
    case "confirm": {
      const i = pick(input, ["أكّد الطلب", "ابدأ من الأول"]);
      if (i === 1) { s.data = { phone: s.data.phone }; return go("service"); }
      if (i !== 0) return again("اكتب «أكّد الطلب» أو «ابدأ من الأول»:");
      const d = s.data;
      const { data, error } = await db.rpc("public_book", {
        p_customer_name: d.customer_name, p_phone: d.phone, p_patient_name: d.patient_name, p_age: d.age ?? null, p_gender: null,
        p_address: d.address, p_zone: d.zone_id, p_service: d.service_id, p_scheduled_at: d.at,
        p_urgent: !!d.asap && d.service_kind === "quick" && !d.package_id, p_diagnosis: null, p_allergies: null, p_note: d.note ?? null,
        p_promo: null, p_partner_code: null, p_accept_terms: true,
        p_district: d.district ?? null, p_lat: d.lat ?? null, p_lng: d.lng ?? null, p_source: channel === "whatsapp" ? "whatsapp" : "bot",
        p_package: d.package_id ?? null,
      });
      if (error) return again(`ماقدرناش نسجل الطلب: ${errorText(error)}`);
      const res = data as { code: number; token: string };
      s.data.code = res.code; s.data.token = res.token;
      await save("done");
      const pay = await paymentText(res.token, res.code, channel);
      return {
        messages: [
          `✅ طلبك اتسجل برقم #${res.code}`,
          ...(pay ? ["بنكلم أقرب ممرض متاح دلوقتي، وأول ما يتأكد هتعرف مين جاي.", pay]
            : ["هنراجع حالة المريض ونبعتلك السعر النهائي على واتساب خلال دقايق، وبعدها تأكد الحجز."]),
          `تابع طلبك من هنا: ${SITE_URL}/t/${res.token}`,
          "جهّز الروشتة والأدوية أو المحاليل المطلوبة. ولو حالة المريض اتدهورت فجأة كلم الإسعاف 123.",
        ],
        options: ["طلب جديد"],
      };
    }
  }
  return go("service");
}
