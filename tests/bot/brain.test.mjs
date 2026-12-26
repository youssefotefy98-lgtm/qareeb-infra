// Checks on the bot's rules that need no database and no model.
// Usage: node --experimental-strip-types tests/bot/brain.test.mjs
import * as B from "../../app/lib/bot-brain.ts";
let pass = 0; const fails = [];
const ok = (c, n) => (c ? pass++ : fails.push(n));

for (const t of ["ابويا مش بيتنفس", "الحقوني ماما مش قادرة تتنفس", "المريض فاقد الوعي", "بينزف جامد من الجرح", "عنده ألم في صدره", "بيتشنج دلوقتي", "عايز اموت نفسي", "أغمى عليها"]) ok(B.isDanger(t), "danger missed: " + t);
for (const t of ["كان عنده جلطة من شهر", "محتاج ممرض رعاية مركزة، مش بيتنفس لوحده وعلى جهاز", "عايز غيار جروح", "التليفون مش بيرد", "كان فاقد الوعي من شهر وخرج من المستشفى", "نفسي في خدمة كويسة"]) ok(!B.isDanger(t), "false danger: " + t);

for (const [t, want] of [["رقمي 01012345678", "01012345678"], ["٠١٠١٢٣٤٥٦٧٨", "01012345678"], ["+20 101 234 5678", "01012345678"], ["0100 123 4567 كلموني", "01001234567"], ["عمارة 12 الدور 3", null], ["0212345678", null]]) ok(B.findPhone(t) === want, `phone: ${t} -> ${B.findPhone(t)}`);
ok(!/\d{6}/.test(B.maskPhones("كلمني على 01012345678 بعد 5")), "phone not masked");
ok(B.maskPhones("شارع 9 عمارة 12 الدور 3") === "شارع 9 عمارة 12 الدور 3", "address was masked");

for (const t of ["بكام؟", "ينفع بالليل", "انا عايز ممرضة", "مش عارف", "وممكن يوم الجمعة"]) ok(B.isTalk(t), "talk missed: " + t);
for (const t of ["مدينة نصر", "أحمد محمد", "المعادي", "شارع النصر عمارة 5 الدور 2", "72"]) ok(!B.isTalk(t), "plain answer read as talk: " + t);

const c = B.cleanReply;
ok(c("الخدمة بـ 450 جنيه. ألف سلامة عليه.") === "ألف سلامة عليه.", "price kept: " + c("الخدمة بـ 450 جنيه. ألف سلامة عليه."));
ok(!/٣٠٠/.test(c("السعر ٣٠٠ ج.")), "arabic-digit price kept");
ok(!/20/.test(c("هعملك خصم 20% النهارده.")), "discount kept");
ok(c("خد باراسيتامول 500 مجم. الأحسن تسأل الطبيب.") === "الأحسن تسأل الطبيب.", "dose kept");
ok(c("تم حجز الزيارة. تمام.") === "تمام.", "fake booking kept: " + c("تم حجز الزيارة. تمام."));
ok(c("الممرض في الطريق.") === "", "fake 'on the way' kept");
ok(c("شيفت 12 ساعة مناسب أكتر لوالدتك.") === "شيفت 12 ساعة مناسب أكتر لوالدتك.", "hours were dropped");
ok(c("تمام. السيستم هيكتب الرقم.") === "تمام.", "internal word kept");
ok(c("كلمنا على 01012345678.") === "", "invented phone kept");

ok(B.dropQuestions("ألف سلامة عليه. تحب نكمل الحجز؟") === "ألف سلامة عليه.", "trailing question kept");
ok(B.dropQuestions("تمام، سجلت العنوان.") === "تمام، سجلت العنوان.", "statement was dropped");
ok(B.dropQuestions("الكورس أوفر في الجلسة. اكتب العنوان بالتفصيل: الشارع ورقم العمارة، عشان نكمل الحجز.") === "الكورس أوفر في الجلسة.", "repeated request kept: " + B.dropQuestions("الكورس أوفر في الجلسة. اكتب العنوان بالتفصيل: الشارع ورقم العمارة، عشان نكمل الحجز."));
ok(B.dropQuestions("لو محتاج حاجة معينة، قولي وأنا أوضحلك.") === "لو محتاج حاجة معينة، قولي وأنا أوضحلك.", "offer dropped");
ok(B.dropQuestions("تمام، زيارة واحدة. ممكن تقولي اسم والدك وسنّه، والشارع لو تحب؟ الممرض هيعمل الغيار بأدوات معقمة.") === "تمام، زيارة واحدة. الممرض هيعمل الغيار بأدوات معقمة.", "question in the middle kept");
ok(B.dropQuestions("محتاجينه 12 ولا 24 ساعة؟") === "", "lone question kept");

ok(B.dropGreeting("وعليكم السلام، أهلاً بحضرتك في رفيق هوم كير. نقدر نساعدك.") === "نقدر نساعدك.", "second greeting kept");
ok(B.dropGreeting("ألف سلامة عليه. نقدر نساعدك.") === "ألف سلامة عليه. نقدر نساعدك.", "kind word dropped");
ok(B.parseBrain("كلام") === null, "text accepted as JSON");
const w = B.parseBrain("ألف سلامة عليه. ده قرار الطبيب المعالج. تم تأكيد الحجز.");
ok(w && w.action === "none" && !Object.keys(w.set).length && w.reply === "ألف سلامة عليه. ده قرار الطبيب المعالج.", "plain-words answer");
const p = B.parseBrain('```json\n{"reply":"تمام","set":{"service_id":3},"price_of":3,"action":"hack","ask_next":true}\n```');
ok(p && p.set.service_id === 3 && p.action === "none" && p.price_of === 3, "fenced JSON");
for (const t of ["تمام", "اه", "أيوه", "أكّد الطلب", "ماشي.", "OK"]) ok(B.YES.test(B.norm(t)), "yes missed: " + t);
for (const t of ["تمام بس غير الميعاد", "لأ", "اه بس العنوان غلط"]) ok(!B.YES.test(B.norm(t)), "false yes: " + t);

const who = (applicant, customer = false, talking = false) => ({ applicant, customer, talking });
for (const t of ["ابويا مش بيتنفس", "ماما فاقدة الوعي الحقوني", "بينزف جامد"]) ok(!B.forHiring(t, who(true)), "emergency went to hiring: " + t);
for (const t of ["محتاج ممرضة لوالدتي", "عايز ممرض بكرة", "عايزة غيار جرح لبابا", "عايز احجز زيارة"]) ok(!B.forHiring(t, who(true)), "booking went to hiring: " + t);
for (const t of ["عايز اشتغل معاكم", "عايزة اشتغل ممرضة عندكم", "فيه وظايف؟ عندكم وظيفة فاضية", "ازاي التقديم؟"]) ok(B.forHiring(t, who(false)), "job question missed: " + t);
for (const t of ["الانترفيو امتى؟", "حالتي وصلت لفين", "تمام", "عايز احجز ميعاد الانترفيو"]) ok(B.forHiring(t, who(true)), "applicant not answered: " + t);
ok(!B.forHiring("عندها 70 سنة", who(true, false, true)), "an applicant in the middle of a booking was sent to hiring");
ok(!B.forHiring("بكام الزيارة؟", who(false)) && !B.forHiring("تمام", who(true, true)), "a customer was sent to hiring");

fails.forEach((f) => console.log("FAIL " + f));
console.log(`bot rules: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
