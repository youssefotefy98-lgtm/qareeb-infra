-- Hiring: apply -> automatic screen -> book an interview slot -> calendar/Meet -> reminder -> decision -> account -> papers -> contract.
-- Points: leaderboard order and privacy.
select t.anon();
select count(*) as before from net.sent where url like '%qareeb-hiring' \gset
select t.throws($$select public_apply('سامي','0115555','male','technician',true,true,3::smallint,'{}',array[1]::smallint[],'','')$$, 'الموبايل', 'رقم موبايل غلط مرفوض');
select t.throws($$select public_apply('كريم','01100000002','male','technician',true,true,3::smallint,'{}',array[1]::smallint[],'','')$$, 'مسجل عندنا كممرض', 'ممرض شغال معانا مايقدمش تاني');
-- outside the zones we serve
select (public_apply('سامي','01155554444','male','technician',true,true,3::smallint,array['حقن'],array[1]::smallint[],'بدر','كل الأيام'))->>'stage' as s1 \gset
select t.eq(:'s1'::text, 'applied', 'متقدم من منطقة مش شغالين فيها: يفضل "متقدم" بملاحظة');
select t.ok((select screen_note is not null from applicants where phone='01155554444'), 'سبب الفرز مكتوب للإدارة');
-- a nurse without a practice license
select (public_apply('رحاب','01155554445','female','specialist',false,true,2::smallint,array['جروح'],array[(select id from zones where name_ar='القاهرة')]::smallint[],'مدينة نصر',''))->>'stage' as s2 \gset
select t.eq(:'s2'::text, 'applied', 'ممرضة من غير ترخيص ماتعديش الفرز');
-- an aide does not need a license
select public_apply('منة الله أحمد','01155554446','female','aide',null,null,1::smallint,array['رعاية مسنين'],array[(select id from zones where name_ar='القاهرة')]::smallint[],'المعادي','الصبح','mena@test.com') as a \gset
select (:'a'::jsonb->>'token') as tok \gset
select t.eq(:'a'::jsonb->>'stage', 'screening', 'مساعدة تمريض في منطقتنا: تعدي الفرز');
select t.eq((select count(*)::int from net.sent where url like '%qareeb-hiring') - :before, 3, 'كل متقدم اتبعتله رسالة (3 متقدمين = 3 رسايل)');
select t.eq((select body->>'event' from net.sent where url like '%qareeb-hiring' order by id desc limit 1), 'hiring_screened', 'رسالة "اختار ميعاد الإنترفيو" للي عدّى');
select t.eq((public_apply('منة','01155554446','female','aide',null,null,1::smallint,'{}',array[(select id from zones where name_ar='القاهرة')]::smallint[],'',''))->>'existing', 'true', 'لو قدم تاني بنفس الرقم: نفس التقديم، مش تقديم جديد');
select t.eq((select count(*)::int from applicants where phone='01155554446'), 1, 'مفيش تقديم مكرر');
-- interview slots follow the settings: Sun-Thu, 19:00 to 22:00 Cairo, 20 minutes each, only in the future
select t.ok((select count(*) from interview_slots(:'tok')) > 10, 'فيه مواعيد متاحة');
select t.ok((select bool_and(extract(dow from slot at time zone 'Africa/Cairo') between 0 and 4) from interview_slots(:'tok')), 'المواعيد من الحد للخميس بس');
select t.ok((select bool_and((slot at time zone 'Africa/Cairo')::time >= '19:00' and (slot at time zone 'Africa/Cairo')::time + interval '20 minutes' <= '22:00') from interview_slots(:'tok')), 'كل المواعيد بين 7 و10 بالليل');
select t.ok((select bool_and(slot > now()) from interview_slots(:'tok')), 'مفيش ميعاد في الماضي');
select t.eq((select count(*)::int from (select slot from interview_slots(:'tok') group by slot having count(*) > 1) d), 0, 'مفيش ميعاد مكرر');
select slot as s1 from interview_slots(:'tok') order by slot limit 1 \gset
select t.throws(format('select book_interview(%L, %L)', :'tok', now() + interval '3 hours 7 minutes'), 'مش متاح', 'مايتحجزش ميعاد مش من المواعيد');
select t.eq((book_interview(:'tok', :'s1'))->>'stage', 'interview', 'منة حجزت أول ميعاد');
select t.eq((select body->>'event' from net.sent where url like '%qareeb-hiring' order by id desc limit 1), 'hiring_booked', 'n8n اتبلغ يعمل إيفنت الكاليندر بالـ Meet');
select t.ok((select body->'interview'->>'start' is not null and body->'interview'->>'end' is not null from net.sent where url like '%qareeb-hiring' order by id desc limit 1), 'الإيفنت فيه بداية ونهاية');
select t.eq((select body->'interviewer'->>'name' from net.sent where url like '%qareeb-hiring' order by id desc limit 1), 'محمد سامح', 'اللي هيعمل الإنترفيو: محمد سامح');
-- a second applicant cannot take the same slot
select public_apply('هبة','01155554447','female','aide',null,null,0::smallint,'{}',array[(select id from zones where name_ar='الجيزة')]::smallint[],'الدقي','') as b \gset
select t.eq((select count(*)::int from interview_slots((:'b'::jsonb->>'token')::uuid) where slot = :'s1'), 0, 'الميعاد المحجوز اختفى عند الباقيين');
select t.throws(format('select book_interview(%L, %L)', (:'b'::jsonb->>'token'), :'s1'), 'اتحجز', 'مينفعش اتنين في نفس الميعاد');
-- calendar link comes back from n8n through the app (service role only)
select id as aid from applicants where token=:'tok' \gset
set role anon;
select t.throws(format('select set_interview_meet(%L, %L, %L)', :'aid', 'https://evil.example', 'x'), 'permission', 'زائر مايقدرش يحط لينك الاجتماع');
reset role;
select t.lives(format('select set_interview_meet(%L, %L, %L)', :'aid', 'https://meet.google.com/abc-defg-hij', 'evt1'), 'n8n يحفظ لينك Meet ورقم الإيفنت');
select t.eq((select body->>'event' from net.sent where url like '%qareeb-hiring' order by id desc limit 1), 'hiring_meet_ready', 'المتقدم ومحمد اتبعتلهم الميعاد واللينك');
-- rebooking keeps the old calendar event id so n8n deletes it
select slot as s2 from interview_slots(:'tok') order by slot offset 5 limit 1 \gset
select t.lives(format('select book_interview(%L, %L)', :'tok', :'s2'), 'منة تغيّر الميعاد');
select t.eq((select old_event_id from applicants where id=:'aid'), 'evt1', 'الإيفنت القديم متسجل عشان يتمسح من الكاليندر');
select t.eq((select body->>'event' from net.sent where url like '%qareeb-hiring' order by id desc limit 1), 'hiring_rebooked', 'n8n اتبلغ بتغيير الميعاد');
select t.ok((select meet_link is null from applicants where id=:'aid'), 'اللينك القديم اتشال لحد ما يتعمل الجديد');
-- reminder about an hour before, once
update applicants set interview_at = now() + interval '60 minutes' where id=:'aid';
select t.eq(remind_interviews(), 1, 'تذكير قبل الإنترفيو بساعة');
select t.eq(remind_interviews(), 0, 'التذكير مايتكررش');
update applicants set interview_at = now() + interval '3 hours', reminded_at = null where id=:'aid';
select t.eq(remind_interviews(), 0, 'مفيش تذكير قبل الميعاد بـ 3 ساعات');
select t.ok(exists (select 1 from cron.job where command ilike '%remind_interviews%'), 'التذكير متجدول كل شوية تلقائي');
-- decision
select t.login('00000000-0000-0000-0000-00000000000d');
select t.throws(format('select decide_applicant((select id from applicants where phone=%L), false, null, null)', '01155554447'), 'سبب', 'الرفض لازم سبب');
select t.lives(format('select decide_applicant((select id from applicants where phone=%L), false, %L, null)', '01155554447', 'محتاجين خبرة أكتر'), 'رفض هبة بسبب محترم');
select t.eq((select body->>'event' from net.sent where url like '%qareeb-hiring' order by id desc limit 1), 'hiring_rejected', 'هبة اتبعتلها رسالة الرفض');
select t.anon();
select t.throws($$select public_apply('هبة','01155554447','female','aide',null,null,0::smallint,'{}',array[1]::smallint[],'','')$$, 'بعد', 'المرفوض مايقدمش تاني قبل 3 شهور');
select t.login('00000000-0000-0000-0000-00000000000d');
select t.lives(format('select decide_applicant(%L, true, %L, 80::smallint)', :'aid', 'كويسة'), 'منة عدّت الإنترفيو');
select t.eq((select stage::text from applicants where id=:'aid'), 'orientation', 'منة دلوقتي في خطوة الأورينتيشن');
select t.throws(format('select decide_applicant(%L, true, null, null)', :'aid'), 'عدّى خطوة الإنترفيو', 'القرار مايتاخدش مرتين');
select t.throws(format('select link_applicant_nurse(%L, %L)', :'aid', '10000000-0000-0000-0000-000000000001'), 'الأورينتيشن', 'مفيش حساب قبل الأورينتيشن');
select t.lives(format('select decide_orientation(%L, %L)', :'aid', 'pass'), 'منة عدّت الأورينتيشن');
select t.eq((select stage::text from applicants where id=:'aid'), 'documents', 'منة دلوقتي في خطوة الورق');
-- the account is made, then papers. Criminal record is required unless management waives it.
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000c1');
insert into profiles (id, role, full_name, phone) values ('00000000-0000-0000-0000-0000000000c1','nurse','منة الله أحمد','01155554446');
insert into nurses (id, profile_id, full_name, phone, gender, category, status, zone_ids) values ('10000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000c1','منة الله أحمد','01155554446','female','aide','onboarding', array[(select id from zones where name_ar='القاهرة')]);
select t.lives(format('select link_applicant_nurse(%L, %L)', :'aid', '10000000-0000-0000-0000-0000000000c1'), 'الحساب اتربط بالتقديم');
select t.eq((select body->>'event' from net.sent where url like '%qareeb-hiring' order by id desc limit 1), 'hiring_hired', 'منة اتبعتلها رسالة مبروك');
select t.login('00000000-0000-0000-0000-0000000000c1');
select t.throws($$select submit_my_docs(null, null)$$, 'البطاقة', 'من غير البطاقة: الورق مايتبعتش');
insert into nurse_documents (nurse_id, kind, file_path) values ('10000000-0000-0000-0000-0000000000c1', 'national_id', 'x/id');
select t.throws($$select submit_my_docs(null, null)$$, 'الفيش', 'مايبعتش الورق من غير الفيش');
select t.login('00000000-0000-0000-0000-00000000000d');
select t.lives($$select waive_criminal_record('10000000-0000-0000-0000-0000000000c1', 14)$$, 'الإدارة تأجل الفيش أسبوعين');
select t.login('00000000-0000-0000-0000-0000000000c1');
select t.lives($$select submit_my_docs(null, null)$$, 'بعد التأجيل: مساعدة التمريض تبعت البطاقة بس (من غير نقابة ولا ترخيص)');
-- a nurse (not an aide) still needs the syndicate card and a license number
reset role;
update nurses set category='technician', docs_status='missing' where id='10000000-0000-0000-0000-0000000000c1';
select t.throws($$select submit_my_docs(null, null)$$, 'النقابة', 'الممرض لازم كارنيه النقابة');
insert into nurse_documents (nurse_id, kind, file_path) values ('10000000-0000-0000-0000-0000000000c1', 'syndicate_card', 'x/s');
select t.throws($$select submit_my_docs('123', null)$$, 'صورة ترخيص', 'الممرض لازم صورة الترخيص');
insert into nurse_documents (nurse_id, kind, file_path) values ('10000000-0000-0000-0000-0000000000c1', 'license', 'x/l');
select t.throws($$select submit_my_docs('123', null)$$, 'المؤهل', 'والمؤهل');
insert into nurse_documents (nurse_id, kind, file_path) values ('10000000-0000-0000-0000-0000000000c1', 'qualification', 'x/q');
select t.throws($$select submit_my_docs(null, null)$$, 'رقم ترخيص', 'الممرض لازم رقم الترخيص');
select t.throws($$select submit_my_docs('123', current_date - 1)$$, 'منتهي', 'ترخيص منتهي مرفوض');
update nurses set category='aide' where id='10000000-0000-0000-0000-0000000000c1';
-- no offers before the contract is accepted
select t.throws($$insert into offers (request_id, nurse_id) values ((select id from requests limit 1), '10000000-0000-0000-0000-0000000000c1')$$, 'عقد|contract', 'مفيش عروض لممرض ماوافقش على العقد');
select t.lives($$select accept_contract()$$, 'منة توافق على العقد الحر');
select t.ok((select contract_accepted_at is not null from nurses where id='10000000-0000-0000-0000-0000000000c1'), 'الموافقة اتسجلت بالوقت');
select t.throws($$select set_my_avatar('00000000-0000-0000-0000-0000000000b1/me.jpg')$$, 'مسار', 'ماتقدرش تحط صورة في فولدر حد تاني');
select t.lives($$select set_my_avatar('00000000-0000-0000-0000-0000000000c1/me.jpg')$$, 'تحط صورتها');
-- approving papers marks the applicant accepted
reset role;
select t.login('00000000-0000-0000-0000-00000000000d');
select t.eq((select status::text from nurses where id='10000000-0000-0000-0000-0000000000c1'), 'onboarding', 'قبل قبول الورق: الحساب لسه مش متفعل');
select t.lives($$select review_nurse_docs('10000000-0000-0000-0000-0000000000c1', true)$$, 'الإدارة قبلت الورق (الفيش متأجل)');
select t.eq((select stage::text from applicants where id=:'aid'), 'accepted', 'الورق اتقبل والعقد متوافق عليه: المتقدمة اتفعلت');
select t.eq((select status::text from nurses where id='10000000-0000-0000-0000-0000000000c1'), 'approved', 'الحساب اتفعل لوحده');
select t.anon();
-- applicants list is management only
set role anon;
select t.eq((select count(*)::int from applicants), 0, 'زائر مايشوفش المتقدمين');
reset role;
-- leaderboard: most completed visits first
select t.login('00000000-0000-0000-0000-0000000000b2');
select t.ok((select bool_and(a.visits >= b.visits) from leaderboard('all') a join leaderboard('all') b on b.rank = a.rank + 1), 'الترتيب بعدد الزيارات من الأكتر للأقل');
select t.eq((select count(*)::int from leaderboard('all') where is_me), 1, 'الممرض شايف نفسه في الترتيب');
select t.eq((select count(*)::int from leaderboard('all') l join nurses n on n.id = l.nurse_id where n.status <> 'approved'), 0, 'الموقوفين مش في الترتيب');
select t.ok((select rank from leaderboard('all') where name like 'منى%') = 1, 'منى الأولى (عندها أكتر زيارات)');
