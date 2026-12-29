const r = $input.first().json.body || {};
const cfg = $('Qareeb Settings').first().json;
const p = r.patient || {};
const c = r.customer || {};
const price = r.price || {};
const pay = r.pay || {};
const sources = { website: 'الموقع', whatsapp: 'بوت الواتساب', bot: 'شات الموقع', partner: 'شريك', phone: 'تليفون', admin: 'الإدارة' };
const cats = { specialist: 'أخصائي', technician: 'فني', aide: 'مساعد' };
const reasons = { promo: 'كود خصم', manual: 'خصم من الإدارة', nearby: 'ممرض قريب' };
const site = String(cfg.siteUrl || 'https://qareeb-admin.youssefotefy.cloud').replace(/\/$/, '');
const track = r.track_token ? site + '/t/' + r.track_token : '';
const deposit = Number(price.deposit || 0);
const needDeposit = pay.required !== false && deposit > 0;
// Egyptian numbers: 010... -> 2010...
const wa = (phone) => { let d = String(phone || '').replace(/[^0-9]/g, ''); if (d.startsWith('0020')) d = d.slice(2); if (d.startsWith('0')) d = '2' + d; return d.length >= 11 || (String(phone || '').trim().startsWith('+') && d.length >= 9) ? d : ''; };

const lines = [];
lines.push((r.urgent ? '🚨 طلب عاجل' : '🆕 طلب جديد') + ' في رفيق هوم كير #' + r.code);
lines.push('');
lines.push('الخدمة: ' + (r.service || '-') + (r.hours ? ' (' + Number(r.hours) + ' ساعة)' : ''));
if (Number(r.sessions) > 1) lines.push('📦 ' + (r.package || 'باقة') + ': ' + r.sessions + ' جلسة' + (Number(r.every_days) > 1 ? ' يوم بعد يوم' : ' كل يوم') + '، ' + r.unit_price + ' ج للجلسة');
lines.push((Number(r.sessions) > 1 ? 'أول يوم: ' : 'الميعاد: ') + (r.scheduled_at || '-'));
lines.push('المنطقة: ' + ([p.district, r.zone].filter(Boolean).join('، ') || '-'));
lines.push('العنوان: ' + (p.address || '-'));
if (p.maps_url) lines.push('📍 ' + p.maps_url);
lines.push('');
lines.push('العميل: ' + (c.name || '-') + ' - ' + (c.phone || '-'));
let patient = 'المريض: ' + (p.name || '-');
if (p.age) patient += '، ' + p.age + ' سنة';
lines.push(patient);
if (p.diagnosis) lines.push('التشخيص: ' + p.diagnosis);
if (p.allergies) lines.push('⚠️ حساسية: ' + p.allergies);
lines.push('المصدر: ' + (sources[r.source] || r.source || '-') + (r.partner ? ' (' + r.partner + ')' : ''));
if (price.total != null) {
  let line = 'السعر: ' + price.total + ' ج | الممرض ' + price.nurse + ' ج';
  if (Number(price.discount) > 0) {
    line += '\n🏷️ ' + (reasons[price.discount_reason] || 'خصم') + (price.promo_code ? ' ' + price.promo_code : '') + ': -' + price.discount + ' ج (السعر الأصلي ' + price.list + ' ج)';
  }
  lines.push(line);
  if (r.price_confirmed === false && r.price_auto) lines.push('🧮 ده السعر قبل بيانات المريض. السعر النهائي هيتحسب ويتبعت للعميل لوحده أول ما يأكد البيانات.');
  else if (r.price_confirmed === false) lines.push('🔍 ده سعر مبدئي من الجدول. راجع الحالة وحدد السعر النهائي من لوحة الإدارة (الطلب ← السعر النهائي)، والعميل هيوصله تلقائياً.');
  else if (needDeposit) lines.push('💳 ' + (Number(r.sessions) > 1 ? (deposit >= Number(price.total) ? 'الباقة مقدماً' : 'أول أسبوع مقدماً') : deposit >= Number(price.total) ? 'مطلوب مقدماً' : 'دفعة تأكيد الحجز') + ': ' + deposit + ' ج (ماتأكدش الحركة قبل ما يوصل)');
} else {
  lines.push('السعر: لسه متحسبش (راجع جدول الأسعار)');
}
lines.push('');
const auto = r.auto_offers || [];
const s = r.suggestions || [];
if (r.chosen) {
  lines.push('⭐ العميل اختار بنفسه: ' + r.chosen + (r.chosen_only ? ' (ومش عايز حد غيره)' : ''));
  lines.push('اتبعتله الطلب، ولو اعتذر ' + (r.chosen_only ? 'العميل هيختار حد تاني.' : 'بنسأل أقرب المتاحين لوحدنا.'));
} else if (auto.length) {
  lines.push('📲 اتبعت تلقائياً على التطبيق لـ: ' + auto.join('، '));
  lines.push('أول واحد يقول متاح هيوصلك، وانت تأكّد عليه يتحرك.');
} else if (s.length) {
  lines.push('أنسب الممرضين:');
  s.forEach((n, i) => {
    const parts = [n.name, cats[n.category] || n.category];
    if (n.distance_km != null) parts.push(n.distance_km + ' كم');
    parts.push(n.available ? '✅ متاح' : '⏳ مش مسجل متاح');
    parts.push(n.points + ' نقطة');
    lines.push((i + 1) + '. ' + parts.join(' - '));
  });
  lines.push('');
  lines.push('⚠️ مفيش ممرض متاح اتبعتله تلقائياً. افتح لوحة الإدارة واختار الممرض بنفسك.');
} else {
  lines.push('⚠️ مفيش ممرض مناسب، محتاج تدخل منك.');
}

// one message per management number (comma-separated in Qareeb Settings)
const out = String(cfg.adminWhatsapp || '').split(',').map((x) => x.trim()).filter(Boolean)
  .map((number) => ({ json: { number, instance: cfg.evolutionInstance, text: lines.join('\n'), code: r.code, to: 'admin' } }));

// website, partner and management bookings: the customer gets the payment details and the tracking link
// (bot and WhatsApp bookings already got them in the chat)
if (cfg.notifyCustomers && ['website', 'partner', 'admin', 'phone'].includes(r.source) && wa(c.phone)) {
  const L = ['أهلاً ' + (c.name || '') + ' 👋', 'استلمنا طلبك #' + r.code + ' (' + (r.package || r.service || '') + (Number(r.sessions) > 1 ? '، أول يوم ' : ' - ') + (r.scheduled_at || '') + ').'];
  if (r.price_confirmed === false) {
    if (r.price_auto) L.push('', 'السعر النهائي بيتحسب من بيانات المريض، وهيوصلك هنا أول ما تأكدها من لينك المتابعة.');
    // the price depends on the case: management reviews it and the final price comes in the next message
    else L.push('', 'هنراجع حالة المريض ونبعتلك السعر النهائي هنا خلال دقايق، وبعدها تأكد الحجز.');
  } else if (needDeposit) {
    L.push('');
    L.push('💳 عشان الحجز يتأكد والممرض يتحرك، ' + (pay.card ? 'ادفع ' : 'حوّل ') + (Number(r.sessions) > 1 ? (deposit >= Number(price.total) ? 'قيمة الباقة ' : 'أول أسبوع ') : deposit >= Number(price.total) ? 'المبلغ ' : 'دفعة تأكيد الحجز ') + deposit + ' ج' + (deposit < Number(price.total) ? ' (أو المبلغ كامل ' + price.total + ' ج)' : '') + (pay.card ? ' بالفيزا من لينك المتابعة.' : ' على:'));
    if (pay.card) { /* the tracking link at the end opens the payment page */ }
    else if (pay.instapay) L.push('إنستاباي: ' + pay.instapay);
    if (!pay.card && pay.wallet) L.push('محفظة: ' + pay.wallet);
    if (!pay.card && !pay.instapay && !pay.wallet) L.push('(بيانات التحويل هتوصلك من فريق رفيق هوم كير في رسالة حالاً)');
    else if (!pay.card) {
      if (pay.account_name) L.push('باسم: ' + pay.account_name);
      L.push('واكتب في ملاحظة التحويل: طلب #' + r.code);
    }
    if (!pay.card) L.push('وبعدها ابعت صورة التحويل هنا.');
  } else {
    L.push('بنكلم أقرب ممرض متاح، وهنبلغك أول ما يتأكد.');
  }
  if (track) L.push('', 'تابع طلبك من هنا: ' + track);
  L.push('— رفيق هوم كير');
  out.push({ json: { number: wa(c.phone), instance: cfg.evolutionInstance, text: L.join('\n'), code: r.code, to: 'customer' } });
}
return out;

