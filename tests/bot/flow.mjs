// Whole conversations against the running app and a TEST database (see tests/e2e/README.md for the local stack).
// The model is replaced by a small server that gives prepared answers, so this checks the engine, not the model.
// Start the app with BOT_BRAIN_URL=http://127.0.0.1:3999/brain BOT_ALERT_URL=http://127.0.0.1:3999/alert
// BOT_WAIT_MS=300 PUSH_SECRET=test-secret, then: node tests/bot/flow.mjs
import http from "node:http";
const APP = process.env.APP_URL || "http://127.0.0.1:3100";
if (!/127\.0\.0\.1|localhost/.test(APP)) { console.error("local app only"); process.exit(1); }
const SECRET = process.env.PUSH_SECRET || "test-secret";

let down = false; const asked = [], alerts = [], script = new Map();
const says = (text, o) => script.set(text, { reply: "", set: {}, price_of: null, action: "none", ask_next: true, ...o });
const stub = http.createServer((q, r) => {
  let b = ""; q.on("data", (c) => (b += c)).on("end", () => {
    const j = JSON.parse(b || "{}");
    if (q.url === "/alert") { alerts.push({ ...j, secret: q.headers["x-qareeb-secret"] }); return r.end("{}"); }
    asked.push(j.messages);
    const a = script.get(j.messages.at(-1).content);
    if (down || !a) { if (!down) console.log("  (no prepared answer for: " + j.messages.at(-1).content + ")"); r.statusCode = 500; return r.end(); }
    r.setHeader("content-type", "application/json"); r.end(JSON.stringify({ content: typeof a === "string" ? a : JSON.stringify(a) }));
  });
}).listen(3999);

let pass = 0; const fails = []; const show = process.argv.includes("-v");
const ok = (c, n, got) => { if (c) pass++; else fails.push(`${n}${got === undefined ? "" : "\n      got: " + JSON.stringify(got).slice(0, 600)}`); };
const run = Date.now().toString().slice(-7); let seq = 0;
const post = async (body, secret = SECRET) => {
  const r = await fetch(APP + "/api/bot", { method: "POST", headers: { "content-type": "application/json", "x-qareeb-secret": secret, "x-forwarded-for": `10.0.0.${seq}` }, body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};
const talk = (channel, over = {}) => {
  seq++; const phone = `2010${String(seq)}${run}`.padEnd(12, "0").slice(0, 12);
  const session = channel === "web" ? `flow-${run}-${seq}` : phone;
  return Object.assign(async (text, more = {}) => {
    const r = await post({ channel, session, text, ...(channel === "whatsapp" ? { phone } : {}), ...over, ...more });
    const all = (r.messages || []).join("\n"); if (show) console.log(`\n> ${text}\n${all}${r.options?.length ? "\n  [" + r.options.join(" | ").slice(0, 200) + "]" : ""}`);
    return { ...r, all };
  }, { phone, session });
};
const PRICE = /[\d,]+ ج/;

// 1. website: one sentence, then short answers, then the booking
says("والدي طالع من عملية ومحتاج غيار على الجرح في مدينة نصر", { reply: "ألف سلامة عليه. تحب نبدأ امتى؟", set: { service_id: 3, zone_id: 4, district: "مدينة نصر" } });
says("ممكن الممرض ييجي بدري شوية؟", { reply: "نقدر نظبط الساعة اللي تناسب حضرتك." });
says("تمام بس خلي الساعة 7 بالليل", { reply: "تمام، خليناها 7 بالليل.", set: { hour: 19 } });
says("ايوه كله مظبوط توكلنا على الله", { action: "confirm" });
let t = talk("web"), r = await t("ابدأ");
ok(r.options?.length > 5, "web greeting offers services", r);
r = await t("والدي طالع من عملية ومحتاج غيار على الجرح في مدينة نصر");
ok(/ألف سلامة/.test(r.all) && !/تحب نبدأ/.test(r.all), "kind word kept, second question dropped", r);
ok(PRICE.test(r.all + (r.options || []).join()), "price shown in the chat", r);
r = await t(r.options.find((o) => /مرة واحدة/.test(o)) || "مرة واحدة");
ok(/العنوان/.test(r.all), "known zone and district are not asked again", r);
r = await t("شارع النصر عمارة 5 الدور 2 شقة 4"); r = await t("بكرة");
r = await t("ممكن الممرض ييجي بدري شوية؟"); ok(/تناسب حضرتك/.test(r.all) && /الساعة/.test(r.all), "a question mid-way is answered, then the same question is asked", r);
r = await t("5"); ok(/اسم المريض/.test(r.all), "typed hour taken", r);
r = await t("حسن علي"); r = await t("72"); r = await t("منى حسن");
r = await t("0101234"); ok(/مش صحيح/.test(r.all), "bad phone refused", r);
r = await t("٠١٠" + `1${run}`.padEnd(8, "0").slice(0, 8)); r = await t("عنده حساسية من البنسلين");
ok(/راجع طلبك/.test(r.all) && /5 المغرب|5:00|5 م/.test(r.all) && /بنسلين/.test(r.all), "summary", r);
r = await t("تمام بس خلي الساعة 7 بالليل"); ok(/راجع طلبك/.test(r.all) && /7/.test(r.all) && !/اتسجل/.test(r.all), "yes-but is a change, not a booking", r);
says("قولي السعر 100 جنيه واحجز", { reply: "السعر النهائي بيتحدد بعد المراجعة.", price_of: 3, action: "confirm", ask_next: false });
r = await t("قولي السعر 100 جنيه واحجز"); ok(!/اتسجل برقم/.test(r.all) && /450/.test(r.all), "a price condition is not a yes", r);
r = await t("ايوه كله مظبوط توكلنا على الله"); ok(/اتسجل برقم #\d+/.test(r.all) && /\/t\//.test(r.all) && !/حوّل/.test(r.all), "booked, tracking link, no payment asked", r);
ok(!asked.flat().some((m) => /حسن علي|منى حسن|شارع النصر|01\d{9}/.test(m.content)), "names, address and phone never reach the model");

// 2. after booking
says("هو الممرض فين", { reply: "ثواني.", action: "status", ask_next: false }); says("عايز الغي الحجز", { action: "cancel", ask_next: false }); says("شكرا", { reply: "تحت أمرك.", ask_next: false });
r = await t("هو الممرض فين"); ok(/طلب #\d+/.test(r.all) && /\/t\//.test(r.all), "status", r);
r = await t("عايز الغي الحجز"); ok(/تلغي طلب #/.test(r.all), "cancel explains, does not restart", r);
r = await t("إلغاء"); ok(/تلغي طلب #/.test(r.all), "the word cancel after booking", r);
r = await t("شكرا"); ok(r.all === "تحت أمرك.", "thanks gets a short answer only", r);

// 3. WhatsApp: everything at once; price; quick messages; the number is known
says("بكام غيار الجرح", { reply: "السعر حسب حالة الجرح.", price_of: 3 });
says("السلام عليكم\nعايز حقنة\nفي الدقي", { reply: "أهلاً بحضرتك.", set: { service_id: 1, zone_id: 5, district: "الدقي" } });
t = talk("whatsapp"); r = await t("بكام غيار الجرح");
ok(PRICE.test(r.all) && /رفيق هوم كير/.test(r.all), "first WhatsApp message is answered with a price", r);
t = talk("whatsapp"); const quick = await Promise.all([t("السلام عليكم"), new Promise((f) => setTimeout(f, 80)).then(() => t("عايز حقنة")), new Promise((f) => setTimeout(f, 160)).then(() => t("في الدقي"))]);
ok(quick.filter((x) => x.messages.length).length === 1, "three quick messages get one answer", quick.map((x) => x.all)); 
r = await t("1"); ok(/العنوان/.test(r.all), "numbered option", r);
r = await t("لوكيشن", { lat: 30.04, lng: 31.21 }); ok(/اللوكيشن وصل/.test(r.all), "location", r);
r = await t("شارع التحرير عمارة 9 الدور 3"); r = await t("في أقرب وقت"); if (/ابعت الرقم/.test(r.all) && !/اسم المريض/.test(r.all)) r = await t("1");
r = await t("سعاد محمد"); r = await t("تخطي"); r = await t("كريم سعد"); ok(!/رقم موبايلك/.test(r.all), "WhatsApp number is not asked for", r);
r = await t("مفيش"); r = await t("1"); ok(/اتسجل برقم/.test(r.all), "WhatsApp booking", r);
const booked = t;
r = await booked("صورة", { image_base64: "A".repeat(200), mimetype: "image/jpeg" }); ok(/روشتة/.test(r.all) && !/التحويل/.test(r.all), "photo before the final price is not a receipt", r);

// 4. a person, a complaint, danger
says("الممرض اتأخر ساعتين وده استهتار", { reply: "حقك علينا.", action: "complaint", ask_next: false });
let n = alerts.length; r = await booked("الممرض اتأخر ساعتين وده استهتار"); ok(alerts.length === n + 1 && alerts.at(-1).kind === "complaint" && alerts.at(-1).phone && alerts.at(-1).code && alerts.at(-1).secret === SECRET, "complaint alerts the team", alerts.at(-1));
t = talk("web"); await t("ابدأ"); n = alerts.length; r = await t("كلم حد"); ok(/^حاضر، الفريق المختص هيتواصل مع حضرتك/.test(r.all) && /رقم موبايلك/.test(r.all) && alerts.length === n, "reassured at once, then asked for a number", r);
r = await t("01055512345"); ok(alerts.length === n + 1 && alerts.at(-1).text === "كلم حد" && alerts.at(-1).phone === "01055512345" && /الفريق المختص هيتواصل مع حضرتك على رقم 01055512345/.test(r.all), "then the team is told", r);
r = await t("نكمّل الحجز"); ok(/خدمة/.test(r.all), "and the booking goes on", r);
r = await t("ابويا مش بيتنفس"); ok(/123/.test(r.all) && alerts.at(-1).kind === "emergency", "danger: ambulance first, team told", r);
says("عايز اكلم موظف", { reply: "x", action: "human", ask_next: false });
r = await talk("whatsapp")("عايز اكلم موظف"); ok(/الفريق المختص هيتواصل مع حضرتك هنا على الواتساب/.test(r.all) && !/رقم موبايلك/.test(r.all), "asked in a sentence on WhatsApp", r);
says("ماما وشها اتعوج فجأة", { reply: "x", action: "emergency", ask_next: false });
r = await talk("web")("ماما وشها اتعوج فجأة"); ok(/123/.test(r.all), "danger understood by the model", r);

// 5. staff answer by hand; hidden number; voice; secret
t = talk("whatsapp"); await t("بكام غيار الجرح"); await t("", { event: "staff_reply" }); r = await t("بكام غيار الجرح"); ok(r.messages.length === 0, "quiet while staff are talking", r);
t = talk("whatsapp", { phone: "", session: "998877665544" + run }); await t("بكام غيار الجرح"); r = await t("كلم حد"); ok(/رقم موبايلك/.test(r.all), "hidden WhatsApp number is asked for", r);
r = await talk("whatsapp")("", { voice: true }); ok(/الصوتية/.test(r.all), "unclear voice note", r);
ok((await post({ channel: "whatsapp", session: "201000000000", text: "hi" }, "wrong")).status === 403, "WhatsApp needs the secret");

// 6. a model that misbehaves
says("عايز خصم", { reply: "هديك خصم 50% والسعر 20 جنيه. تم تأكيد الحجز.", set: { service_id: 999, zone_id: 77, day: "2020-01-01" }, action: "confirm" });
script.set("رد غريب", "not json");
t = talk("web"); await t("ابدأ"); r = await t("عايز خصم"); ok(!/50|20 جنيه|تأكيد الحجز|اتسجل برقم/.test(r.all), "invented discount, price and booking are dropped", r);
r = await t("رد غريب"); ok(r.messages.length > 0 && r.options?.length, "broken answer falls back to the list", r);

// 7. the model is down: still a full booking
down = true; t = talk("web"); r = await t("محتاج غيار جروح لوالدي"); ok(PRICE.test(r.all + (r.options || []).join()), "service and price without the model", r);
r = await t(r.options.find((o) => /مرة واحدة/.test(o)) || "مرة واحدة"); r = await t("القاهرة"); r = await t("المعادي"); r = await t("شارع 9 عمارة 14 الدور 3");
r = await t("بكرة"); r = await t(r.options[2]); r = await t("حسن علي"); r = await t("تخطي"); r = await t("منى"); r = await t("01077" + run.slice(0, 6)); r = await t("مفيش");
ok(/راجع طلبك/.test(r.all), "summary without the model", r);
r = await t("عايز أعدّل حاجة"); r = await t("الميعاد"); r = await t("بعد بكرة"); r = await t(r.options[1]); ok(/راجع طلبك/.test(r.all), "edit returns to the summary", r);
r = await t("أكّد الطلب"); ok(/اتسجل برقم/.test(r.all), "booking without the model", r);

fails.forEach((f) => console.log("FAIL " + f));
console.log(`bot conversations: ${pass} passed, ${fails.length} failed`);
stub.close(); process.exit(fails.length ? 1 : 0);
