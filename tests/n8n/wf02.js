const cfg = $('Qareeb Settings').first().json;
const e = cfg.body || {};
const r = e.request || {};
const n = e.nurse || null;
const c = e.customer || {};
const p = e.patient || {};
const v = e.visit || {};
const o = e.offer || {};
const pay = e.pay || {};

// Egyptian numbers: 010... -> 2010..., +20... -> 20...
const wa = (phone) => {
  let d = String(phone || '').replace(/[^0-9]/g, '');
  if (d.startsWith('0020')) d = d.slice(2);
  if (d.startsWith('0')) d = '2' + d;
  return d.length >= 11 || (String(phone || '').trim().startsWith('+') && d.length >= 9) ? d : '';
};
const female = n && n.gender === 'female';
const g = (f, m) => (female ? f : m);
const nurseName = n ? n.name : 'الممرض';
const site = String(cfg.siteUrl || 'https://qareeb-admin.youssefotefy.cloud').replace(/\/$/, '');
const track = r.track_token ? site + '/t/' + r.track_token : '';
const nurseSite = String(cfg.nurseUrl || 'https://qareeb-nurse.youssefotefy.cloud').replace(/\/$/, '');
const out = [];
const base = { instance: cfg.evolutionInstance, event: e.event, code: r.code };
const sendWa = (to, number, text) => { if (number) out.push({ json: { ...base, channel: 'whatsapp', to, number, text } }); };
// adminWhatsapp may hold several numbers separated by commas (Yousef, Mohamed)
const admin = (text) => String(cfg.adminWhatsapp || '').split(',').map((x) => wa(x.trim()) || x.trim()).filter(Boolean).forEach((num) => sendWa('admin', num, text));
// a number the family typed into the address or a note is hidden from the nurse (links are left alone)
const PHONE = /((\+|00|٠٠)?[2٢][ .-]?)?[0٠]?[1١][ .-]?[0125٠١٢٥]([ .-]?[0-9٠-٩]){8}(?![0-9٠-٩])|\+?[0-9٠-٩]{8,15}/g;
const hidePhones = (t) => String(t).split(/(https?:\/\/\S+)/).map((x, i) => i % 2 ? x : x.replace(PHONE, '[رقم مخفي]')).join('');
// Nurse WhatsApp: always for the 30-min reminder; for other steps only while the switch is on
const nurseWa = (text, always = false) => { if (cfg.notifyNurses && n && (always || cfg.whatsappOnOfferSent)) sendWa('nurse', wa(n.phone), hidePhones(text)); };
const customer = (text) => { if (cfg.notifyCustomers) sendWa('customer', wa(c.phone), text); };
// App notification to the nurse's phone(s)
const push = (title, body, url, tag) => { if (n && n.phone) out.push({ json: { ...base, channel: 'push', to: 'nurse', phone: n.phone, title, body: hidePhones(body), url, tag } }); };

// booked from abroad: the person in Egypt is the one to call on the day
const cust = (c.name || '-') + (c.phone ? ' (' + c.phone + ')' : '') + (c.local_phone ? '، واللي في مصر: ' + (c.local_name || '-') + ' (' + c.local_phone + ')' : '');
const head = 'طلب #' + r.code + ' - ' + (r.service || '') + '\nالعميل: ' + cust;
const offerLines = (intro) => [intro, '', 'الخدمة: ' + (r.service || '-') + (r.hours ? ' (' + Number(r.hours) + ' ساعة)' : ''), 'الميعاد: ' + (r.scheduled_at || '-'), 'المنطقة: ' + (r.zone || '-'), 'مبلغك: ' + (r.nurse_amount != null ? r.nurse_amount + ' ج' : '-')];
// where to transfer; while the details are not filled in on the prices page, say they are coming and tell management
let payMissing = false;
const payLines = () => {
  const L = [];
  if (pay.instapay) L.push('إنستاباي: ' + pay.instapay);
  if (pay.wallet) L.push('محفظة: ' + pay.wallet);
  if (!L.length) { payMissing = true; L.push('(بيانات التحويل هتوصلك من فريق رفيق هوم كير في رسالة حالاً)'); return L; }
  if (pay.account_name) L.push('باسم: ' + pay.account_name);
  L.push('واكتب في ملاحظة التحويل: طلب #' + r.code);
  return L;
};
// how to pay: by card from the tracking link, or a transfer and its photo
const howToPay = () => pay.card ? ['ادفع بالفيزا من هنا: ' + track, 'مش معاك كارت؟ ردّ علينا هنا ونرتّب الدفع كاش.']
  : [...payLines(), 'وبعدها ابعت صورة التحويل هنا' + (track ? '، أو ارفعها من هنا: ' + track : '.')];
const ج = (x) => Number(x || 0).toLocaleString('en-US') + ' ج';

switch (e.event) {
  case 'offer_sent': {
    push((e.note === 'chosen' ? '⭐ عميل اختارك بالاسم: ' : '🔔 طلب جديد: ') + (r.service || ''), (r.scheduled_at || '') + ' · ' + (r.zone || '') + ' · مبلغك ' + (r.nurse_amount ?? '-') + ' ج\nرد ' + g('متاحة', 'متاح') + ' أو لأ' + (o.expires_at ? ' قبل ' + o.expires_at : ''), '/nurse', 'offer-' + r.code);
    const lines = offerLines('🔔 طلب جديد من رفيق هوم كير #' + r.code);
    if (e.note && !['auto', 'chosen'].includes(e.note)) lines.push('ملاحظة الإدارة: ' + e.note);
    lines.push('', 'افتح تطبيق رفيق هوم كير وقول ' + g('متاحة', 'متاح') + ' أو لأ' + (o.expires_at ? ' قبل الساعة ' + o.expires_at : '') + '.');
    nurseWa(lines.join('\n'));
    break;
  }
  case 'choice_declined':
    // the family picked this person by name. "others": the nearest are being asked meanwhile
    customer('للأسف ' + nurseName.split(' ')[0] + ' مش ' + g('متاحة', 'متاح') + ' في ميعادك (' + (r.scheduled_at || '') + ').\n' + (e.note === 'only' ? 'اختار حد تاني من المتاحين' : 'بنسأل أقرب حد متاح دلوقتي، ولو تحب تختار بنفسك') + (track ? ' من هنا: ' + track : '، ابعتلنا هنا') + '\n— رفيق هوم كير');
    break;
  case 'availability_confirm':
    push('📅 جدولك زي ما هو؟', 'أكّد' + g('ي', '') + ' إتاحتك بضغطة واحدة عشان ' + g('تفضلي ظاهرة', 'تفضل ظاهر') + ' للعملاء', '/nurse', 'availability');
    break;
  case 'availability_lapsed':
    push('👀 العملاء مش شايفينك دلوقتي', 'إتاحتك ماتأكدتش من أسبوع. أكّد' + g('يها', 'ها') + ' بضغطة واحدة', '/nurse', 'availability');
    nurseWa('أهلاً ' + nurseName.split(' ')[0] + ' 👋\nالعملاء بيختاروا مقدم الخدمة بنفسهم من المتاحين، وإنت' + g('ي', '') + ' مش ' + g('ظاهرة', 'ظاهر') + ' ليهم لأن إتاحتك ماتأكدتش من أسبوع.\nأكّد' + g('يها', 'ها') + ' بضغطة واحدة من التطبيق: ' + nurseSite + '/nurse', true);
    break;
  case 'availability_empty':
    push('📅 مفيش إتاحة ليك' + g('ي', '') + ' الأسبوع ده', 'العملاء بيختاروا من المتاحين بس. سجّل' + g('ي', '') + ' أيامك في دقيقة', '/nurse/availability', 'availability');
    nurseWa('أهلاً ' + nurseName.split(' ')[0] + ' 👋\nمفيش أيام متسجلة ليك' + g('ي', '') + ' الأسبوع ده، والعملاء بيختاروا من المتاحين بس.\nسجّل' + g('ي', '') + ' أيامك، أو ' + g('اعملي', 'اعمل') + ' جدول أسبوعي ثابت مرة واحدة وهو يتكرر لوحده: ' + nurseSite + '/nurse/availability', true);
    break;
  case 'online_ending':
    push('⏱️ "متاح دلوقتي" هيتقفل ' + (e.note || ''), 'لسه ' + g('فاضية؟ افتحي', 'فاضي؟ افتح') + ' التطبيق ومدّد' + g('ي', '') + ' الوقت', '/nurse', 'online');
    break;
  case 'online_off':
    push('قفلنا "متاح دلوقتي"', 'طلب #' + (e.note || '') + ' جالك و' + g('ماردّتيش', 'ماردّتش') + ' عليه. لو ' + g('فاضية شغّليها', 'فاضي شغّلها') + ' تاني', '/nurse', 'online');
    break;
  case 'experience_ok':
    push('✅ شهادة الخبرة اتراجعت', 'سنين خبرتك بقت ظاهرة للعملاء', '/nurse/account', 'experience');
    break;
  case 'experience_rejected':
    push('شهادة الخبرة محتاجة تعديل', (e.note || '') + '\nارفع' + g('يها', 'ها') + ' تاني من حسابي', '/nurse/account#docs', 'experience');
    break;
  case 'offer_reminder': {
    push('⏳ لسه مستنيين ردك', (r.service || '') + ' · ' + (r.scheduled_at || '') + '\nرد قبل ' + (e.note || '') + ' بعدها الطلب هيروح لحد تاني', '/nurse', 'offer-' + r.code);
    const lines = offerLines('⏳ لسه مستنيين ردك يا ' + nurseName + ' على طلب #' + r.code);
    lines.push('', 'افتح تطبيق رفيق هوم كير وقول ' + g('متاحة', 'متاح') + ' أو لأ' + (e.note ? ' قبل الساعة ' + e.note : '') + '، بعدها الطلب هيروح لحد تاني.');
    nurseWa(lines.join('\n'), true);
    break;
  }
  case 'offer_expired':
    admin('⌛ ' + nurseName + ' ما ' + g('ردتش', 'ردش') + ' على ' + head + '\nوالمهلة خلصت، ومفيش ممرض تاني متاح نبعتله. الطلب رجع جديد، اختار ممرض من لوحة الإدارة.');
    break;
  case 'nurse_accepted':
    if (e.note !== 'by_phone') {
      const owes = Number(r.deposit_due) > 0 && Number(r.paid) < Number(r.deposit_due) && r.payment_status !== 'waived';
      admin('✅ ' + nurseName + ' ' + g('قالت متاحة', 'قال متاح') + '\n' + head + '\nالميعاد: ' + (r.scheduled_at || '-') + '\n\n' + (owes
        ? '💳 الدفع المقدم (' + ج(Number(r.deposit_due) - Number(r.paid)) + ') لسه ماوصلش. أول ما يوصل أكّد ' + g('عليها تتحرك', 'عليه يتحرك') + '.'
        : 'أكّد ' + g('عليها تتحرك', 'عليه يتحرك') + ' من لوحة الإدارة.'));
    }
    break;
  case 'nurse_declined':
    if (e.note !== 'by_phone' && e.note !== 'others_pending') admin('❌ ' + nurseName + ' ' + g('اعتذرت', 'اعتذر') + ' عن ' + head + '\nاختار ممرض تاني من لوحة الإدارة.');
    break;
  case 'admin_confirmed': {
    push('🚗 اتأكد! ' + g('اتحركي', 'اتحرك') + ' لـ ' + (r.service || ''), (r.scheduled_at || '') + ' · ' + (p.address || '') + '\nافتح التطبيق للعنوان والخريطة', '/nurse/visits', 'visit-' + r.code);
    const lines = ['🚗 اتأكد! ' + g('اتحركي', 'اتحرك') + ' لطلب #' + r.code, '', 'الخدمة: ' + (r.service || '-'), 'الميعاد: ' + (r.scheduled_at || '-')];
    if (Number(r.sessions) > 1) lines.push('📦 ' + (r.package || 'باقة') + ': ' + r.sessions + ' جلسة بنفس الميعاد، ودي جلسة ' + (r.session_no || 1) + '.');
    let pl = 'المريض: ' + (p.name || '-'); if (p.age) pl += '، ' + p.age + ' سنة'; lines.push(pl);
    if (p.allergies) lines.push('⚠️ حساسية: ' + p.allergies);
    lines.push('العنوان: ' + (p.address || '-'));
    if (p.maps_url) lines.push('الخريطة: ' + p.maps_url);
    // the nurse is never told what the client paid or owes
    lines.push('💰 الدفع لرفيق هوم كير مباشرة. ماتطلبش كاش، ولو الأسرة احتاجت تدفعلك كاش سجّله في التطبيق.');
    lines.push('🔒 التواصل مع الأسرة من خلال الإدارة بس، وممنوع تبادل الأرقام.');
    lines.push('', 'اضغط "اتحركت" في التطبيق أول ما ' + g('تنزلي', 'تنزل') + '.');
    nurseWa(lines.join('\n'));
    customer('أهلاً ' + (c.name || '') + ' 👋\n' + (Number(r.sessions) > 1 ? 'تم تأكيد ' + (r.package || r.service || '') + '، وأول جلسة يوم ' + (r.scheduled_at || '') + '.\n' : 'تم تأكيد زيارة ' + (r.service || '') + ' يوم ' + (r.scheduled_at || '') + '.\n') + g('الممرضة', 'الممرض') + ': ' + nurseName + '\nهنبلغك لما ' + g('تكون', 'يكون') + ' في الطريق.' + (track ? '\nتابع من هنا: ' + track : '') + '\n— رفيق هوم كير');
    break;
  }
  case 'confirm_ask':
  case 'confirm_reminder': {
    // e.note = "بكرة الساعة 8:00 ص"
    const again = e.event === 'confirm_reminder';
    push((again ? '⏳ لسه مستنيين تأكيدك: ' : '📅 عندك شيفت ') + (e.note || ''), (r.service || '') + (p.address ? ' · ' + p.address : '') + '\n' + g('افتحي التطبيق وأكدي إنك جاية', 'افتح التطبيق وأكد إنك جاي'), '/nurse', 'confirm-' + r.code);
    nurseWa((again ? '⏳ لسه مستنيين تأكيدك يا ' + nurseName : '📅 عندك شيفت ' + (e.note || '') + ' يا ' + nurseName) + '\n\nالخدمة: ' + (r.service || '-') + ' (طلب #' + r.code + ')\nالميعاد: ' + (e.note || '-') + '\nالعنوان: ' + (p.address || '-')
      + '\n\n' + g('أكدي إنك جاية', 'أكد إنك جاي') + ' من التطبيق: ' + nurseSite + '/nurse\nلو عندك ظرف ' + g('قولي', 'قول') + ' من دلوقتي من نفس المكان، عشان نلحق نلاقي بديل للمريض.' + (v.back_out_by ? '\nلازم ' + g('تبلّغينا', 'تبلّغنا') + ' قبل ' + v.back_out_by + '، وبعدها الرجوع من غير عذر بيوقف الطلبات الجديدة.' : ''), true);
    break;
  }
  case 'not_confirmed':
    admin('❓ ' + nurseName + ' ما ' + g('أكدتش إنها', 'أكدش إنه') + ' ' + g('جاية', 'جاي') + ' شيفت ' + (e.note || '') + '\n' + head + '\nكلّم' + g('ها', 'ه') + (n && n.phone ? ': ' + n.phone : '') + '، وسجّل التأكيد أو بدّل الممرض من صفحة الطلب.');
    break;
  case 'penalty':
    push('اتسجل عليك رجوع في شيفت طلب #' + r.code, e.note || '', '/nurse/account', 'penalty-' + r.code);
    nurseWa('الإدارة راجعت شيفت طلب #' + r.code + ' واتسجل إنه رجوع من غير عذر: ' + (e.note || '') + '\nلو عندك عذر بإثبات (مرض، حادثة، حالة وفاة) ابعته للإدارة وهنراجعه.', true);
    break;
  case 'penalty_lifted':
    push('✅ العذر اتقبل', e.note || '', '/nurse/account', 'penalty-' + r.code);
    nurseWa('✅ العذر بتاعك في شيفت طلب #' + r.code + ' اتقبل. ' + (e.note || ''), true);
    break;
  case 'visit_reminder': {
    const m = Number(v.minutes_left), h = Math.round(m / 60);
    const left = !(m > 0) ? 'قرب ميعاد' : m < 50 ? 'فاضل ' + m + ' دقيقة على' : h <= 1 ? 'فاضل ساعة على' : h === 2 ? 'فاضل ساعتين على' : 'فاضل ' + h + ' ساعات على';
    push('⏰ ' + left + ' زيارتك', (r.service || '') + ' الساعة ' + (v.clock || '') + ' · ' + (p.address || ''), '/nurse/visits', 'visit-' + r.code);
    nurseWa('⏰ ' + left + ' زيارة #' + r.code + ' (' + (r.service || '') + ')\nالميعاد: الساعة ' + (v.clock || '-') + '\nالعنوان: ' + (p.address || '-') + (p.maps_url ? '\n' + p.maps_url : '') + '\n\n' + g('جهّزي نفسك واتحركي', 'جهّز نفسك واتحرك') + ' بدري، و' + g('اضغطي', 'اضغط') + ' "اتحركت" أول ما ' + g('تنزلي', 'تنزل') + '.');
    break;
  }
  case 'not_moving':
    push('⚠️ ' + g('لسه ماتحركتيش', 'لسه ماتحركتش'), 'زيارة ' + (r.service || '') + ' الساعة ' + (v.clock || '') + '. اضغط "اتحركت" أول ما ' + g('تنزلي', 'تنزل'), '/nurse/visits', 'visit-' + r.code);
    admin('⚠️ ' + nurseName + ' لسه ما ' + g('اتحركتش', 'اتحركش') + '\n' + head + '\nالميعاد: ' + (v.starts_at || r.scheduled_at || '-') + '\nكلّم' + g('ها', 'ه') + (n && n.phone ? ': ' + n.phone : '') + ' أو بدّل الممرض من اللوحة.');
    break;
  case 'on_the_way':
    // e.note = expected arrival, an estimate from the distance
    customer(nurseName + ' في الطريق ليك دلوقتي 🚗' + (e.note ? '\nالمتوقع ' + g('توصل', 'يوصل') + ' حوالي ' + e.note + '.' : '') + (track ? '\nتابع وشوف كود الأمان من هنا: ' + track : '') + '\n— رفيق هوم كير');
    break;
  case 'nurse_late':
    customer('⏰ ' + nurseName + ' ' + g('هتتأخر', 'هيتأخر') + ' شوية، والمتوقع ' + g('توصل', 'يوصل') + ' حوالي ' + (e.note || '') + '. نعتذر عن التأخير.' + (track ? '\nتابع من هنا: ' + track : '') + '\n— رفيق هوم كير');
    admin('⏰ ' + nurseName + ' ' + g('بلّغت إنها هتتأخر', 'بلّغ إنه هيتأخر') + '، والوصول المتوقع ' + (e.note || '') + '\n' + head + '\nالميعاد: ' + (r.scheduled_at || '-') + '\nالعميل وصله الوقت الجديد.');
    break;
  case 'nurse_problem': {
    const L = ['🆘 ' + nurseName + ' ' + g('عندها', 'عنده') + ' مشكلة: ' + (e.note || '-'), head, 'الميعاد: ' + (r.scheduled_at || '-')];
    if (p.address) L.push('العنوان: ' + p.address);
    if (p.maps_url) L.push('الخريطة: ' + p.maps_url);
    L.push('', 'كلّم الأسرة' + (c.phone ? ' (' + c.phone + ')' : '') + ' و' + nurseName + (n && n.phone ? ' (' + n.phone + ')' : '') + ' حالاً.');
    admin(L.join('\n'));
    break;
  }
  case 'nurse_out':
    // the written guarantee on the site: told at once, and free to change the time or cancel. Management already has the nurse's own message
    customer('نعتذر لك، ' + nurseName + ' ' + g('حصلها ظرف ومش هتقدر', 'حصله ظرف ومش هيقدر') + ' ' + g('تيجي', 'ييجي') + ' في الميعاد (' + (e.note || r.scheduled_at || '') + ').\nبندوّرلك على بديل دلوقتي، وهنبلغك أول ما يتأكد.\n\nلو تحب تغيّر الميعاد أو تلغي من غير أي رسوم، ردّ علينا هنا.' + (track ? '\nتابع من هنا: ' + track : '') + '\n— رفيق هوم كير');
    break;
  case 'arrived':
    customer('📍 ' + nurseName + ' ' + g('وصلت', 'وصل') + ' عند الباب. قبل ما تفتح، اسأل' + g('ها', 'ه') + ' على كود الأمان وطابقه باللي عندك' + (track ? ' هنا: ' + track : ' في صفحة المتابعة') + '\n— رفيق هوم كير');
    if (Number(v.late_minutes) > 10) admin('⏰ ' + nurseName + ' ' + g('وصلت', 'وصل') + ' متأخر ' + v.late_minutes + ' دقيقة\n' + head);
    break;
  case 'shift_time_up':
    // e.note = when the shift started
    push('⏰ وقت الشيفت خلص', (r.service || '') + '\n' + g('اكتبي', 'اكتب') + ' التقرير و' + g('قفّلي', 'قفّل') + ' الشيفت من التطبيق', '/nurse/visits', 'visit-' + r.code);
    nurseWa('⏰ وقت الشيفت خلص يا ' + nurseName + ' (طلب #' + r.code + '، بدأ ' + (e.note || '') + ').\n' + g('اكتبي', 'اكتب') + ' التقرير و' + g('قفّلي', 'قفّل') + ' الشيفت من التطبيق عشان وقتك يتسجل صح.');
    break;
  case 'shift_early':
    admin('⏱️ ' + nurseName + ' ' + g('خلّصت', 'خلّص') + ' الشيفت بدري\n' + head + (Number(r.sessions) > 1 && r.session_no ? '\nجلسة ' + r.session_no + ' من ' + r.sessions : '') + '\n' + (e.note || '') + '\n\nمبلغ الممرض وحساب العميل زي ما هما. لو محتاجين يتعدلوا، القرار ليك.');
    break;
  case 'completed': {
    // the readings stay on the link: WhatsApp messages get forwarded and show on the lock screen
    const report = r.family_report && track;
    // a package session that is not the last one: a short note
    if (Number(r.sessions) > 1 && Number(r.session_no) < Number(r.sessions)) { customer('✓ جلسة ' + r.session_no + ' من ' + r.sessions + ' في ' + (r.package || 'الباقة') + ' خلصت.' + (report ? '\nاقرا تقرير ' + g('الممرضة', 'الممرض') + ' من هنا: ' + track : track ? '\nتابع من هنا: ' + track : '') + '\n— رفيق هوم كير'); break; }
    // when money is still due, balance_due sends the thanks together with the amount
    if (Number(r.left) > 0) break;
    // no "rate us" while the patient is unwell
    if (r.patient_urgent) { customer('الزيارة خلصت.' + (report ? ' اقرا تقرير ' + g('الممرضة', 'الممرض') + ' من هنا: ' + track : '') + '\nلو محتاج أي حاجة ابعتلنا هنا، ولو فيه خطر على المريض كلّم الإسعاف 123 على طول.\n— رفيق هوم كير'); break; }
    customer('الزيارة خلصت، شكراً لثقتك في رفيق هوم كير 💚' + (track ? '\n' + (report ? 'اقرا تقرير ' + g('الممرضة', 'الممرض') + ' وقيّم الزيارة' : 'قيّم الزيارة') + ' من هنا: ' + track : '') + '\nلو عندك أي ملاحظة ابعتهالنا هنا.');
    break;
  }
  case 'balance_due': {
    const L = ['الزيارة خلصت، شكراً لثقتك في رفيق هوم كير 💚'];
    if (r.family_report && track) L.push('اقرا تقرير ' + g('الممرضة', 'الممرض') + ' من هنا: ' + track);
    L.push('', 'المتبقي على طلب #' + r.code + ': ' + ج(e.note || r.left) + (pay.card ? '.' : '، حوّله على:'));
    if (pay.card) L.push(...howToPay());
    else L.push(...payLines(), 'وبعدها ابعت صورة التحويل هنا' + (r.family_report && track ? '، أو ارفعها من نفس اللينك.' : track ? '، أو ارفعها من هنا: ' + track : '.'));
    L.push('— رفيق هوم كير');
    customer(L.join('\n'));
    break;
  }
  case 'price_set': {
    // management reviewed the case: the final price, then how to pay
    const dep = Number(r.deposit_due) - Number(r.paid || 0);
    const what = Number(r.sessions) > 1 ? (dep >= Number(r.total) ? 'قيمة الباقة' : 'أول أسبوع') : dep >= Number(r.total) ? 'المبلغ' : 'دفعة تأكيد الحجز';
    const L = ['✅ راجعنا الحالة' + (c.name ? ' يا ' + c.name : '') + '.', 'السعر النهائي لـ ' + (r.package || r.service || 'طلبك') + ' (طلب #' + r.code + '): ' + ج(r.total)];
    if (dep > 0 && r.payment_status !== 'waived') {
      L.push('', '💳 عشان الحجز يتأكد والممرض يتحرك، ' + (pay.card ? 'ادفع ' : 'حوّل ') + what + ' ' + ج(dep) + (dep < Number(r.total) ? ' (أو المبلغ كامل ' + ج(r.total) + ')' : '') + (pay.card ? '.' : ' على:'));
      L.push(...howToPay());
    } else {
      L.push('بنأكد مع الممرض دلوقتي وهنبلغك أول ما يتحرك.' + (track ? '\nتابع من هنا: ' + track : ''));
    }
    L.push('— رفيق هوم كير');
    customer(L.join('\n'));
    break;
  }
  case 'payment_submitted':
    admin('💳 تحويل جديد ' + ج(e.note) + ' على ' + head + '\nاتأكد إن الفلوس وصلت الحساب، وبعدين أكّده من لوحة الإدارة (الطلبات ← تحويلات).');
    break;
  case 'payment_confirmed': {
    const before = ['new', 'offered', 'nurse_accepted'].includes(r.status);
    let t = '✅ استلمنا ' + ج(e.note) + ' لطلب #' + r.code + '.';
    if (Number(r.left) > 0) t += (before ? ' حجزك اتأكد، وهنبلغك بالممرض أول ما يتحدد.' : '') + '\nالباقي ' + ج(r.left) + (r.status === 'completed' ? '.' : Number(r.sessions) > 1 ? ' بيتدفع أسبوع بأسبوع.' : ' بعد الزيارة.');
    else t += ' الحساب كده متدفع بالكامل' + (before ? '، وهنبلغك بالممرض أول ما يتحدد.' : '.');
    customer(t + '\n— رفيق هوم كير');
    if (r.status === 'nurse_accepted') admin('💳 الفلوس وصلت على ' + head + '\n' + nurseName + ' مستني، أكّد ' + g('عليها تتحرك', 'عليه يتحرك') + ' من لوحة الإدارة.');
    break;
  }
  case 'payment_rejected':
    customer('التحويل اللي بعته لطلب #' + r.code + ' ماتأكدش: ' + (e.note || '') + '\nلو في مشكلة ردّ علينا هنا' + (track ? '، أو ابعت التحويل من جديد من هنا: ' + track : '.') + '\n— رفيق هوم كير');
    break;
  case 'package_topup': {
    const L = ['⏳ الأيام المدفوعة في ' + (r.package || 'الباقة') + ' (طلب #' + r.code + ') قربت تخلص.', 'عشان الجلسات تكمل من غير وقفة، ' + (pay.card ? 'ادفع ' : 'حوّل ') + ج(e.note) + ' للأسبوع الجاي' + (pay.card ? '.' : ' على:')];
    L.push(...howToPay());
    L.push('— رفيق هوم كير');
    customer(L.join('\n'));
    admin('⏳ ' + head + '\nالباقة محتاجة دفع الأسبوع الجاي (' + ج(e.note) + '). العميل وصله تذكير.');
    break;
  }
  case 'refund_due':
    customer('تم إلغاء ' + (Number(r.sessions) > 1 ? 'الباقة' : 'طلبك') + ' #' + r.code + '.' + (r.cancelled_by === 'qareeb' ? ' ونعتذر جداً عن ده.' : '') + '\nهيرجعلك ' + ج(e.note) + ' خلال 7 أيام بنفس طريقة الدفع اللي دفعت بيها.' + (pay.card ? '' : ' لو عايزها على رقم تاني ردّ علينا هنا.') + '\n— رفيق هوم كير');
    admin('💸 مستحق استرداد ' + ج(e.note) + ' على ' + head + '\nرجّعهم خلال 7 أيام بنفس طريقة الدفع، وسجّل الاسترداد من لوحة الإدارة.');
    break;
  case 'refund_sent':
    customer('✅ رجّعنالك ' + ج(e.note) + ' على طلب #' + r.code + '. لو مش ظاهر عندك خلال يوم كلمنا هنا.\n— رفيق هوم كير');
    break;
  case 'nurse_changed': {
    push('📅 ' + g('اتسجلتي', 'اتسجلت') + ' على حالة: ' + (r.package || r.service || ''), (e.note || '') + '\nافتح التطبيق للعنوان وتفاصيل الحالة', '/nurse/visits', 'visit-' + r.code);
    const lines = ['📅 ' + g('اتسجلتي', 'اتسجلت') + ' على طلب #' + r.code, '', 'الخدمة: ' + (r.package || r.service || '-'), 'المواعيد: ' + (e.note || '-')];
    let pl = 'المريض: ' + (p.name || '-'); if (p.age) pl += '، ' + p.age + ' سنة'; lines.push(pl);
    if (p.allergies) lines.push('⚠️ حساسية: ' + p.allergies);
    lines.push('العنوان: ' + (p.address || '-'));
    if (p.maps_url) lines.push('الخريطة: ' + p.maps_url);
    lines.push('', 'الجلسات ظاهرة في "زياراتي" في التطبيق. اضغط "اتحركت" أول ما ' + g('تنزلي', 'تنزل') + ' كل مرة.');
    nurseWa(lines.join('\n'), true);
    customer('📅 ' + g('الممرضة', 'الممرض') + ' ' + nurseName + ' ' + g('هتكون', 'هيكون') + ' معاك في ' + (e.note || 'الجلسات الجاية') + '.' + (track ? '\nتابع من هنا: ' + track : '') + '\n— رفيق هوم كير');
    break;
  }
  case 'session_removed':
    push('🔁 اتغير جدولك', (r.package || r.service || '') + ': ' + (e.note || ''), '/nurse/visits', 'visit-' + r.code);
    nurseWa('🔁 ' + (e.note || 'جلسات') + ' في طلب #' + r.code + ' (' + (r.package || r.service || '') + ') اتنقلت لحد تاني. شكراً ليك، ولو فيه أي حاجة كلم الإدارة.', true);
    break;
  case 'shift_open':
    push('📣 شيفت متاح: ' + (r.service || ''), (r.zone || '') + ' · ' + (e.note || '') + '\nسجّل لو ' + g('متاحة', 'متاح'), '/nurse', 'open-' + r.code);
    nurseWa('📣 شيفت متاح من رفيق هوم كير\n\nالخدمة: ' + (r.package || r.service || '-') + '\nالمنطقة: ' + (r.zone || '-') + '\nالمواعيد: ' + (e.note || '-') + '\n\nلو ' + g('متاحة', 'متاح') + ' افتح التطبيق ودوس "سجّلني"، والإدارة هتأكد على واحد.');
    break;
  case 'shift_claimed':
    admin('🙋 ' + nurseName + ' ' + g('عايزة تاخد', 'عايز ياخد') + ' ' + (e.note || 'شيفت') + '\n' + head + '\nوافق من الروستر أو من صفحة الطلب.');
    break;
  case 'cash_collected':
    admin('💵 ' + nurseName + ' ' + g('استلمت', 'استلم') + ' كاش ' + ج(e.note) + ' من العميل على ' + head + '\nهيتخصم من مستحقات' + g('ها', 'ه') + ' في التسوية.');
    break;
  case 'emergency': {
    const lines = ['🚨🚨 طوارئ من ' + nurseName + (n && n.phone ? ' (' + n.phone + ')' : ''), 'طلب #' + r.code + ' - ' + (r.service || ''), '', 'السبب: ' + (e.note || '-')];
    lines.push('المريض: ' + (p.name || '-') + (p.age ? '، ' + p.age + ' سنة' : ''));
    if (p.address) lines.push('العنوان: ' + p.address);
    if (p.maps_url) lines.push('الخريطة: ' + p.maps_url);
    lines.push('أهل المريض: ' + cust, '', 'كلّم' + g('ها', 'ه') + ' حالاً.');
    admin(lines.join('\n'));
    break;
  }
  case 'patient_urgent': {
    // the nurse wrote in the report that the patient is urgent; the readings are on the request page
    const L = ['🚨 حالة عاجلة: ' + (p.name || '-') + (p.age ? '، ' + p.age + ' سنة' : ''), 'طلب #' + r.code + ' - ' + (r.service || ''), '', nurseName + ' ' + g('كتبت', 'كتب') + ' في التقرير إن حالة المريض عاجلة.'];
    if (e.note) L.push('"' + e.note + '"');
    L.push('', 'كلّم أهل المريض: ' + cust, 'و' + nurseName + (n && n.phone ? ': ' + n.phone : ''));
    if (p.address) L.push('العنوان: ' + p.address);
    if (p.maps_url) L.push('الخريطة: ' + p.maps_url);
    L.push('', 'التقرير كامل في صفحة الطلب. لما تخلص دوس "اتابعت" في لوحة الإدارة.');
    admin(L.join('\n'));
    break;
  }
  case 'reading_alert': {
    // a reading outside the limits the doctor approved; the family is called by a person, not by this message
    const L = ['⚠️ قراءة برّه الحدود: ' + (p.name || '-') + (p.age ? '، ' + p.age + ' سنة' : ''), 'طلب #' + r.code + ' - ' + (r.service || ''), '', (e.note || '-'), '', 'كلّم ' + nurseName + (n && n.phone ? ': ' + n.phone : ''), 'وأهل المريض: ' + cust];
    L.push('', 'التقرير كامل في صفحة الطلب. لما تخلص دوس "اتابعت" في لوحة الإدارة.');
    admin(L.join('\n'));
    break;
  }
  case 'daily_summary': {
    const m = (x) => Number(x || 0).toLocaleString('en-US') + ' ج';
    const L = ['📊 ملخص رفيق هوم كير - ' + (e.day || ''), '',
      'طلبات جديدة: ' + (e.new_requests || 0), 'زيارات خلصت: ' + (e.completed || 0) + ' (إيراد ' + m(e.revenue) + '، صافي رفيق هوم كير ' + m(e.company) + ')',
      'اتلغى: ' + (e.cancelled || 0), '',
      'الشهر لحد دلوقتي: ' + (e.month_completed || 0) + ' زيارة، صافي ' + m(e.month_company), '',
      'زيارات بكرة: ' + (e.tomorrow_visits || 0) + ' · ممرضين متاحين بكرة: ' + (e.nurses_tomorrow || 0)];
    const warn = [];
    if (e.need_action) warn.push('⏳ ' + e.need_action + ' طلب مستني قرار');
    if (Number(e.unpaid) > 0) warn.push('💰 فلوس لسه متحصّلتش: ' + m(e.unpaid));
    if (e.open_complaints) warn.push('⚠️ ' + e.open_complaints + ' شكوى مفتوحة');
    if (e.low_ratings) warn.push('⭐ ' + e.low_ratings + ' تقييم ضعيف النهارده');
    if (e.docs_pending) warn.push('📄 ' + e.docs_pending + ' ممرض مستني مراجعة ورقه');
    if (warn.length) L.push('', ...warn);
    admin(L.join('\n'));
    break;
  }
  case 'cancelled':
    admin('🚫 ' + head + '\nاتلغى' + (r.cancelled_by === 'customer' ? ' من العميل' : r.cancelled_by === 'qareeb' ? ' من رفيق هوم كير' : '') + (r.cancel_reason ? ': ' + r.cancel_reason : '.')
      + (Number(r.refund_due) > 0 ? '' : Number(r.paid) > 0 ? '\n💳 العميل دافع ' + ج(r.paid) + ' ومفيش استرداد حسب السياسة.' : ''));
    if (r.cancelled_by && !(Number(r.refund_due) > 0)) customer('تم إلغاء ' + (Number(r.sessions) > 1 ? 'الباقة' : 'طلبك') + ' #' + r.code + '.' + (r.cancelled_by === 'qareeb' ? ' ونعتذر جداً عن ده.' : '') + ' لو محتاج حاجة إحنا موجودين هنا.\n— رفيق هوم كير');
    if (n) {
      push('🚫 طلب اتلغى', (r.service || '') + ' · ' + (r.scheduled_at || ''), '/nurse', 'offer-' + r.code);
      nurseWa('🚫 طلب #' + r.code + ' (' + (r.service || '') + ' - ' + (r.scheduled_at || '') + ') اتلغى. شكراً ليك.');
    }
    break;
}
if (payMissing) admin('⚠️ بيانات الدفع (إنستاباي/محفظة) مش متسجلة في صفحة الأسعار، فالعميل ماوصلهوش رقم التحويل.\n' + head + '\nابعتله الرقم بنفسك، وسجّل البيانات عشان الرسايل تبقى كاملة.');
return out;

