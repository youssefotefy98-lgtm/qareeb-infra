const cfg = $('Hiring Settings').first().json;
const e = cfg.body || {};
const a = e.applicant || {};
const i = e.interview || {};
const who = e.interviewer || {};
// Egyptian numbers: 010... -> 2010...
const wa = (phone) => { let d = String(phone || '').replace(/[^0-9]/g, ''); if (d.startsWith('0020')) d = d.slice(2); if (d.startsWith('0')) d = '2' + d; return d.length >= 11 ? d : ''; };
const site = String(cfg.siteUrl || 'https://qareeb-admin.youssefotefy.cloud').replace(/\/$/, '');
const link = site + '/join/' + a.token;
const first = String(a.name || '').split(' ')[0];
const cats = { technician: 'ممرض', specialist: 'أخصائي تمريض', aide: 'مساعد تمريض' };
const out = [];
const send = (to, number, text) => { if (number) out.push({ json: { instance: cfg.evolutionInstance, to, number, text, event: e.event } }); };
const applicant = (text) => send('applicant', wa(a.phone), text);
// the interviewer's WhatsApp, or management's numbers when it is not set
const team = (text) => {
  const nums = who.whatsapp ? [wa(who.whatsapp)] : String(cfg.adminWhatsapp || '').split(',').map((x) => wa(x.trim()) || x.trim());
  nums.filter(Boolean).forEach((n) => send('team', n, text));
};
const card = () => [a.name + ' · ' + (cats[a.category] || '-') + (a.experience_years != null ? ' · ' + a.experience_years + ' سنة خبرة' : ''),
  'موبايل: ' + (a.phone || '-') + (a.district ? ' · ساكن ' + a.district : ''),
  (a.skills && a.skills.length ? 'المهارات: ' + a.skills.join('، ') : '')].filter(Boolean).join('\n');

switch (e.event) {
  case 'hiring_screened':
    applicant('أهلاً ' + first + ' 👋 شكراً إنك قدّمت في قريب 💚\nتقديمك اتقبل مبدئياً ✓ فاضل خطوة واحدة: اختار ميعاد الإنترفيو الأونلاين اللي يناسبك من هنا:\n' + link + '\n\nالإنترفيو على جوجل ميت مع ' + (who.name || 'فريق قريب') + '، حوالي 20 دقيقة.\n— قريب');
    team('🧑‍⚕️ متقدم جديد عدّى الفرز\n' + card() + '\nاتبعتله لينك يختار ميعاد.');
    break;
  case 'hiring_not_matched':
    applicant('أهلاً ' + first + ' 👋 شكراً إنك قدّمت في قريب 💚\nللأسف التقديم مش مناسب دلوقتي' + (e.note ? ' (' + e.note + ')' : '') + '. بنحتفظ ببياناتك ولو احتجنا في منطقتك هنكلمك.\n— قريب');
    break;
  case 'hiring_meet_ready':
    if (a.meet_link) {
      applicant('✅ الإنترفيو اتحدد يا ' + first + '\nالميعاد: ' + (i.label || '-') + ' (بتوقيت مصر)\nلينك جوجل ميت: ' + a.meet_link + '\n\nهيوصلك تذكير قبلها بساعة. ادخل من مكان هادي والنت فيه كويس، وخلي البطاقة والكارنيه جنبك.\nلو محتاج تغيّر الميعاد: ' + link + '\n— قريب');
      team('📅 إنترفيو جديد: ' + (i.label || '-') + '\n' + card() + '\nلينك Meet: ' + a.meet_link + '\nاتضاف على الكاليندر. التفاصيل: ' + site + '/admin/hiring');
    } else {
      applicant('✅ الإنترفيو اتحدد يا ' + first + '\nالميعاد: ' + (i.label || '-') + ' (بتوقيت مصر)\nلينك الاجتماع هيوصلك قبل الميعاد.\n— قريب');
      team('⚠️ إنترفيو اتحجز (' + (i.label || '-') + ') بس الكاليندر ماعملش لينك Meet\n' + card() + '\nابعتله لينك الاجتماع بنفسك، واتأكد من ربط جوجل كاليندر في n8n.');
    }
    break;
  case 'hiring_reminder':
    applicant('⏰ فاضل ساعة على الإنترفيو يا ' + first + ' (' + (i.label || '') + ')\n' + (a.meet_link ? 'ادخل من هنا: ' + a.meet_link : 'لينك الاجتماع هيوصلك حالاً.') + '\n— قريب');
    team('⏰ فاضل ساعة على إنترفيو ' + a.name + ' (' + (i.label || '') + ')\n' + (a.meet_link ? a.meet_link + '\n' : '') + card());
    break;
  case 'hiring_rejected':
    applicant('أهلاً ' + first + '، شكراً على وقتك في الإنترفيو 💚\nللأسف مش هنكمل في التقديم ده' + (e.note ? ': ' + e.note : '') + '.\nتقدر تقدّم تاني بعد 3 شهور، وبنتمنالك كل التوفيق.\n— قريب');
    break;
  case 'hiring_hired':
    applicant('مبروك يا ' + first + ' 🎉 عدّيت الإنترفيو وبقيت من فريق قريب.\nاتعملك حساب على التطبيق، وبيانات الدخول هتوصلك في رسالة من الإدارة.\nأول ما تدخل: ارفع ورقك من "حسابي"، ووافق على عقد العمل الحر، وحط صورتك.\n— قريب');
    break;
}
return out;

