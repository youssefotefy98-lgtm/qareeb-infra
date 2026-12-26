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
const o = e.orientation || {};
const aide = a.category === 'aide';
const oWhere = o.mode === 'in_person' ? 'المكان: ' + o.place : 'أونلاين، لينك الدخول: ' + o.place;
const app = site + '/nurse';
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
    applicant('أهلاً ' + first + ' 👋 شكراً إنك قدّمت في رفيق هوم كير 💚\nتقديمك اتقبل مبدئياً ✓ فاضل خطوة واحدة: اختار ميعاد الإنترفيو الأونلاين اللي يناسبك من هنا:\n' + link + '\n\nالإنترفيو على جوجل ميت مع ' + (who.name || 'فريق رفيق هوم كير') + '، حوالي 20 دقيقة.\n— رفيق هوم كير');
    team('🧑‍⚕️ متقدم جديد عدّى الفرز\n' + card() + '\nاتبعتله لينك يختار ميعاد.');
    break;
  case 'hiring_not_matched':
    applicant('أهلاً ' + first + ' 👋 شكراً إنك قدّمت في رفيق هوم كير 💚\nللأسف التقديم مش مناسب دلوقتي' + (e.note ? ' (' + e.note + ')' : '') + '. بنحتفظ ببياناتك ولو احتجنا في منطقتك هنكلمك.\n— رفيق هوم كير');
    break;
  case 'hiring_meet_ready':
    if (a.meet_link) {
      applicant('✅ الإنترفيو اتحدد يا ' + first + '\nالميعاد: ' + (i.label || '-') + ' (بتوقيت مصر)\nلينك جوجل ميت: ' + a.meet_link + '\n\nهيوصلك تذكير قبلها بساعة. ادخل من مكان هادي والنت فيه كويس، وخلي البطاقة والكارنيه جنبك.\nلو محتاج تغيّر الميعاد: ' + link + '\n— رفيق هوم كير');
      team('📅 إنترفيو جديد: ' + (i.label || '-') + '\n' + card() + '\nلينك Meet: ' + a.meet_link + '\nاتضاف على الكاليندر. التفاصيل: ' + site + '/admin/hiring');
    } else {
      applicant('✅ الإنترفيو اتحدد يا ' + first + '\nالميعاد: ' + (i.label || '-') + ' (بتوقيت مصر)\nلينك الاجتماع هيوصلك قبل الميعاد.\n— رفيق هوم كير');
      team('⚠️ إنترفيو اتحجز (' + (i.label || '-') + ') بس الكاليندر ماعملش لينك Meet\n' + card() + '\nابعتله لينك الاجتماع بنفسك، واتأكد من ربط جوجل كاليندر في n8n.');
    }
    break;
  case 'hiring_reminder':
    applicant('⏰ فاضل ساعة على الإنترفيو يا ' + first + ' (' + (i.label || '') + ')\n' + (a.meet_link ? 'ادخل من هنا: ' + a.meet_link : 'لينك الاجتماع هيوصلك حالاً.') + '\n— رفيق هوم كير');
    team('⏰ فاضل ساعة على إنترفيو ' + a.name + ' (' + (i.label || '') + ')\n' + (a.meet_link ? a.meet_link + '\n' : '') + card());
    break;
  case 'hiring_rejected':
    applicant('أهلاً ' + first + '، شكراً على وقتك معانا 💚\nللأسف مش هنكمل في التقديم ده' + (e.note ? ': ' + e.note : '') + '.\nتقدر تقدّم تاني بعد 3 شهور، وبنتمنالك كل التوفيق.\n— رفيق هوم كير');
    break;
  case 'hiring_interview_passed':
    applicant('مبروك يا ' + first + ' 🎉 عدّيت الإنترفيو.\n\nالخطوة الجاية: الأورينتيشن. اختار الميعاد اللي يناسبك من هنا:\n' + link + '\n\nوابدأ من دلوقتي تجهّز ورقك عشان مايأخركش: '
      + (a.has_criminal_record ? 'الفيش والتشبيه' : 'طلّع فيش وتشبيه (بياخد كام يوم)') + '، والبطاقة' + (aide ? '' : '، وكارنيه النقابة، وترخيص المزاولة') + '. هترفعهم بعد الأورينتيشن.\n— رفيق هوم كير');
    break;
  case 'hiring_orientation_booked':
    applicant('✅ الأورينتيشن اتحجز يا ' + first + '\nالميعاد: ' + (o.label || '-') + ' (بتوقيت مصر)\n' + oWhere + '\n\nهيوصلك تذكير قبلها. لو محتاج تغيّر الميعاد: ' + link + '\n— رفيق هوم كير');
    break;
  case 'hiring_orientation_reminder':
    applicant('⏰ تذكير بالأورينتيشن يا ' + first + '\nالميعاد: ' + (o.label || '-') + '\n' + oWhere + '\n— رفيق هوم كير');
    break;
  case 'hiring_orientation_cancelled':
    applicant('أهلاً ' + first + '، معلش اضطرينا نلغي أورينتيشن ' + (o.label || '') + '.\nاختار ميعاد تاني يناسبك من هنا:\n' + link + '\n— رفيق هوم كير');
    break;
  case 'hiring_orientation_absent':
    applicant('أهلاً ' + first + '، ماقدرناش نشوفك في الأورينتيشن.\nلو لسه حابب تكمل معانا، اختار ميعاد تاني من هنا:\n' + link + '\n— رفيق هوم كير');
    break;
  case 'hiring_orientation_repeat':
    applicant('أهلاً ' + first + ' 👋 شكراً إنك حضرت الأورينتيشن.\nمحتاجين تحضره مرة تانية قبل ما نكمل' + (e.note ? '، وركّز على: ' + e.note : '') + '.\nاختار ميعاد من هنا:\n' + link + '\n— رفيق هوم كير');
    break;
  case 'hiring_hired':
    applicant('مبروك يا ' + first + ' 🎉 عدّيت الأورينتيشن.\nاتعملك حساب على التطبيق، وبيانات الدخول هتوصلك في رسالة من الإدارة.\n\nفاضل عليك حاجتين من التطبيق:\n1. ترفع ورقك والفيش وتدوس "ابعت للمراجعة"\n2. توافق على عقد العمل الحر\n\nأول ما نراجع الورق حسابك بيتفعل وتبدأ توصلك الطلبات.\n— رفيق هوم كير');
    break;
  case 'hiring_docs_rejected':
    applicant('أهلاً ' + first + '، راجعنا ورقك وفيه حاجة محتاجة تتعدل' + (e.note ? ': ' + e.note : '') + '.\nعدّلها من التطبيق وابعته للمراجعة تاني: ' + app + '\n— رفيق هوم كير');
    break;
  case 'hiring_activated':
    applicant('🎉 حسابك اتفعل يا ' + first + '، أهلاً بيك في فريق رفيق هوم كير 💚\nسجّل الأيام اللي تقدر تشتغلها وشغّل الإشعارات من التطبيق، وأول ما ييجي طلب مناسب هيوصلك: ' + app + '\n— رفيق هوم كير');
    team('✅ مقدم خدمة جديد اتفعل\n' + card() + (a.criminal_waived_until ? '\nالفيش متأجل لحد ' + a.criminal_waived_until : ''));
    break;
  case 'hiring_criminal_due':
    applicant('⏰ تذكير يا ' + first + ': لازم ترفع الفيش والتشبيه من التطبيق قبل ' + (a.criminal_waived_until || 'نهاية المدة') + '، عشان الطلبات ماتقفش.\n' + app + '\n— رفيق هوم كير');
    break;
  case 'hiring_criminal_expired':
    applicant('أهلاً ' + first + '، مدة تأجيل الفيش خلصت، فالطلبات الجديدة وقفت مؤقتاً.\nارفع الفيش من التطبيق وابعت ورقك للمراجعة، وأول ما نراجعه الطلبات ترجع توصلك: ' + app + '\n— رفيق هوم كير');
    team('⚠️ ' + a.name + ' ماسلّمش الفيش والمدة خلصت، فالطلبات الجديدة وقفت عنه.\nموبايل: ' + (a.phone || '-') + '\nلو محتاج وقت زيادة أجّله من ' + site + '/admin/hiring');
    break;
  case 'hiring_criminal_uploaded':
    team('📄 ' + a.name + ' رفع الفيش اللي كان متأجل. راجعه من ' + site + '/admin/hiring');
    break;
}
return out;

