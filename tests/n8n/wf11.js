const cfg = $('Supplies Settings').first().json;
const e = cfg.body || {};
const o = e.order || {};
const ph = e.pharmacy || {};
const c = e.customer || {};
const site = String(cfg.siteUrl).replace(/\/$/, '');
const track = site + '/t/' + e.track_token;

// Egyptian numbers: 010... -> 2010..., +20... -> 20...
const wa = (phone) => {
  let d = String(phone || '').replace(/[^0-9]/g, '');
  if (d.startsWith('0020')) d = d.slice(2);
  if (d.startsWith('0')) d = '2' + d;
  return d.length >= 11 || (String(phone || '').trim().startsWith('+') && d.length >= 9) ? d : '';
};
const money = (x) => Number(x || 0).toLocaleString('en-US') + ' ج';
const items = (o.items || []).map((i) => '• ' + i.name + ' × ' + i.qty + ' ' + i.unit).join('\n');
const head = 'مستلزمات #' + o.code + ' (طلب #' + o.request_code + ')';

const admins = String(cfg.adminWhatsapp || '').split(',').map((x) => wa(x)).filter(Boolean);
const out = [];
const send = (to, number, text) => { if (number) out.push({ json: { instance: cfg.evolutionInstance, event: e.event, code: o.code, to, number, text } }); };
const admin = (text) => admins.forEach((n) => send('admin', n, text));
// during the trial nobody outside management gets a message: management sees what would have gone out, and to whom
const outside = (to, who, phone, text) => (e.trial !== false ? admin('🧪 تجربة. الرسالة دي كانت هتروح ' + who + ':\n\n' + text) : send(to, wa(phone), text));
const customer = (text) => outside('customer', 'للعميل (' + (c.name || '-') + ')', c.phone, text + '\n— رفيق هوم كير');
const pharmacy = (text) => outside('pharmacy', 'للصيدلية (' + (ph.name || '-') + ')', ph.phone, text);
const link = ph.token ? site + '/pharmacy/' + ph.token : '';

switch (e.event) {
  case 'supplies_ready':
    customer('🩹 الممرض كتب مستلزمات ناقصة عند المريض، ولقيناها في صيدلية ' + ph.name + ':\n' + items + '\n\nالحساب ' + money(o.total) + ' شامل التوصيل' + (Number(o.discount) > 0 ? '، بعد خصم ' + money(o.discount) + ' ليك' : '') + '. بتدفعه للصيدلية عند الاستلام.\n\nمش هنطلب حاجة غير لما توافق من هنا: ' + track);
    break;
  case 'supplies_remind_family':
    customer('بنفكّرك: المستلزمات اللي الممرض كتبها لسه مستنية ردك (' + money(o.total) + '). وافق أو قول مش محتاجها من هنا: ' + track);
    break;
  case 'supplies_sent':
    pharmacy('🛒 طلب مستلزمات جديد من رفيق هوم كير #' + o.code + '\n' + items + '\n\nالمنطقة: ' + (o.district || '-') + '\nالمبلغ من العميل: ' + money(o.total) + '\n\nالعميل وافق ومستني. افتح اللينك واقبل الطلب عشان يظهرلك العنوان: ' + link);
    break;
  case 'supplies_remind_pharmacy':
    pharmacy('⏳ طلب #' + o.code + ' لسه مستني ردك، والعميل منتظر. اقبله أو اعتذر من هنا: ' + link);
    break;
  case 'supplies_silent':
    admin('⏳ صيدلية ' + ph.name + ' ماردتش من نص ساعة على ' + head + '\nكلّمها: ' + (ph.phone || '-') + '\nأو انقل الطلب لصيدلية تانية من صفحة المستلزمات.');
    break;
  case 'supplies_no_pharmacy':
    admin('🔎 ' + head + ' محتاج صيدلية منك' + (e.note ? '\nالصيدلية الأولى اعتذرت: ' + e.note : '') + '\nالمنطقة: ' + (o.district || '-') + '\n' + items + '\nمفيش صيدلية شريكة قريبة عندها كل الأصناف. اختار واحدة من صفحة المستلزمات.');
    break;
  case 'supplies_accepted':
    customer('✅ صيدلية ' + ph.name + ' بتجهّز المستلزمات، والمتوقع توصلك خلال ' + o.minutes + ' دقيقة. جهّز ' + money(o.total) + ' عند الاستلام.\nتابع من هنا: ' + track);
    break;
  case 'supplies_on_the_way':
    customer('🛵 المستلزمات في الطريق ليك من صيدلية ' + ph.name + '. المطلوب عند الاستلام ' + money(o.total) + '.');
    break;
  case 'supplies_delivered':
    customer('📦 الصيدلية بلّغت إن المستلزمات وصلت. لو فيه صنف ناقص أو غلط قولنا من هنا: ' + track);
    break;
  case 'supplies_late':
    admin('⏰ ' + head + ' متأخر عند صيدلية ' + ph.name + '\nكلّمها: ' + (ph.phone || '-') + '\nوالعميل: ' + (c.name || '-') + ' (' + (c.phone || '-') + ')');
    break;
  case 'supplies_problem':
    admin('⚠️ مشكلة في ' + head + ' من صيدلية ' + ph.name + '\n"' + (e.note || '-') + '"\nكلّم العميل: ' + (c.name || '-') + ' (' + (c.phone || '-') + ')\nوالصيدلية: ' + (ph.phone || '-'));
    break;
  case 'supplies_moved':
    pharmacy('↩️ طلب #' + o.code + ' اتنقل لصيدلية تانية، ماتجهزوش حاجة. شكرًا ليكم.');
    break;
  case 'supplies_cancelled':
    // e.note is how far the order had gone: only those who knew about it are told
    if (['sent', 'accepted', 'on_the_way'].includes(e.note)) {
      pharmacy('❌ طلب #' + o.code + ' اتلغى، ماتجهزوش حاجة. نعتذر لكم.');
      customer('طلب المستلزمات #' + o.code + ' اتلغى، ومش مطلوب منك أي حساب عليه. لو محتاج حاجة ردّ علينا هنا.');
    }
    break;
}
return out;
