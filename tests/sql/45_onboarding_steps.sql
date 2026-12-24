-- Onboarding: interview accepted -> orientation (sessions, seats, reminders, results) -> papers + criminal record + contract -> activated by itself.
\set admin '00000000-0000-0000-0000-00000000000d'
\set last 'select body->>''event'' from net.sent where url like ''%qareeb-hiring'' order by id desc limit 1'
select t.anon();
select id as cairo from zones where name_ar='القاهرة' \gset
select (public_apply('ليلى سمير','01155556601','female','aide',null,null,2::smallint,'{}',array[:cairo]::smallint[],'المعادي',''))->>'token' as l \gset
select (public_apply('عمر فؤاد','01155556602','male','aide',null,null,2::smallint,'{}',array[:cairo]::smallint[],'شبرا',''))->>'token' as o \gset
select (public_apply('نهى علي','01155556603','female','aide',null,null,2::smallint,'{}',array[:cairo]::smallint[],'شبرا',''))->>'token' as h \gset
select id as lid from applicants where token=:'l' \gset
select id as oid from applicants where token=:'o' \gset
select id as hid from applicants where token=:'h' \gset

select t.login(:'admin');
insert into orientation_sessions (starts_at, mode, place, capacity) values (now() + interval '3 days', 'online', 'https://meet.google.com/ori-one', 1) returning id as s1 \gset
insert into orientation_sessions (starts_at, mode, place, capacity) values (now() + interval '4 days', 'in_person', 'مدينة نصر، شارع مكرم عبيد', 5) returning id as s2 \gset
insert into orientation_sessions (starts_at, mode, place) values (now() - interval '1 day', 'online', 'https://meet.google.com/past') returning id as past \gset
select t.throws($$insert into orientation_sessions (starts_at, place) values (now() + interval '1 day', ' ')$$, 'check', 'ميعاد أورينتيشن من غير لينك ولا عنوان مرفوض');

-- step order
select t.eq((select count(*)::int from orientation_slots(:'l')), 0, 'قبل قبول الإنترفيو مفيش مواعيد أورينتيشن');
select t.throws(format('select book_orientation(%L, %L)', :'l', :'s1'), 'مش محتاج', 'مايحجزش أورينتيشن قبل ما الإنترفيو يتقبل');
select t.throws(format('select decide_orientation(%L, %L)', :'lid', 'pass'), 'مش في خطوة', 'مايعدّيش الأورينتيشن قبل الإنترفيو');
select t.throws(format('select move_applicant(%L, %L)', :'lid', 'documents'), 'مش معروفة', 'مفيش قفز لخطوة الورق');
select decide_applicant(:'lid', true, null, 85::smallint);
select t.eq((:last), 'hiring_interview_passed', 'قبول الإنترفيو: رسالة فيها لينك الأورينتيشن والفيش');
select decide_applicant(:'oid', true, null, 75::smallint); select decide_applicant(:'hid', true, null, 75::smallint);

-- picking a session
select t.anon();
select t.eq((select count(*)::int from orientation_slots(:'l')), 2, 'بيشوف المواعيد الجاية بس');
select t.eq((select seats from orientation_slots(:'l') where id=:'s1'), 1, 'عدد الأماكن الفاضية صح');
select t.ok((book_orientation(:'l', :'s1'))->'orientation'->>'place' = 'https://meet.google.com/ori-one', 'بعد الحجز اللينك بيظهرله');
select t.eq((select body->'orientation'->>'mode' from net.sent where url like '%qareeb-hiring' order by id desc limit 1), 'online', 'رسالة التأكيد فيها بيانات الأورينتيشن');
select t.eq((select count(*)::int from orientation_slots(:'o') where id=:'s1'), 0, 'الميعاد المكتمل اختفى');
select t.throws(format('select book_orientation(%L, %L)', :'o', :'s1'), 'اكتمل', 'مفيش حجز فوق العدد');
select t.throws(format('select book_orientation(%L, %L)', :'o', :'past'), 'مش متاح', 'مفيش حجز في ميعاد فات');
select book_orientation(:'o', :'s2') \g /dev/null
select book_orientation(:'h', :'s2') \g /dev/null
select t.ok((select public_applicant(:'o')::text not like '%ori-one%'), 'كل واحد بيشوف ميعاده بس');

-- reminders: a day before, then two hours before, once each
update orientation_sessions set starts_at = now() + interval '23 hours' where id=:'s1';
select t.eq(remind_orientation(), 1, 'تذكير قبل الأورينتيشن بيوم');
select t.eq(remind_orientation(), 0, 'تذكير اليوم مايتكررش');
update orientation_sessions set starts_at = now() + interval '110 minutes' where id=:'s1';
select t.eq(remind_orientation(), 1, 'تذكير قبلها بساعتين');
select t.eq(remind_orientation(), 0, 'تذكير الساعتين مايتكررش');
select t.throws(format('select book_orientation(%L, %L)', :'l', :'s2'), 'قرب', 'مايغيّرش الميعاد قبلها بأقل من ساعتين');

-- cancelling a session frees whoever booked it
select t.throws(format('select cancel_orientation(%L)', :'s2'), 'management', 'زائر مايلغيش ميعاد');
select t.login(:'admin');
select t.eq(cancel_orientation(:'s2'), 2, 'إلغاء الميعاد بلّغ الاتنين');
select t.eq((:last), 'hiring_orientation_cancelled', 'رسالة الإلغاء اتبعتت');
select t.ok((select bool_and(orientation_id is null) from applicants where id in (:'oid', :'hid')), 'الاتنين يختاروا ميعاد تاني');
select t.eq(cancel_orientation(:'s2'), 0, 'الإلغاء مايتكررش');

-- results
select t.throws(format('select decide_orientation(%L, %L)', :'oid', 'repeat'), 'يراجعه', 'الإعادة لازم يتكتب فيها يراجع إيه');
select t.lives(format('select decide_orientation(%L, %L)', :'oid', 'absent'), 'عمر ماحضرش');
select t.eq((select orientation_missed::int from applicants where id=:'oid'), 1, 'الغياب متسجل');
select t.lives(format('select decide_orientation(%L, %L, %L)', :'oid', 'repeat', 'خطوات التقرير'), 'عمر يعيد');
select t.eq((select stage::text from applicants where id=:'oid'), 'orientation', 'اللي يعيد يفضل في نفس الخطوة');
select t.throws(format('select decide_orientation(%L, %L)', :'hid', 'reject'), 'سبب', 'الرفض لازم سبب');
select t.lives(format('select decide_orientation(%L, %L, %L)', :'hid', 'reject', 'مواعيدك مش مناسبة'), 'رفض نهى بعد الأورينتيشن');
select t.lives(format('select decide_orientation(%L, %L)', :'lid', 'pass'), 'ليلى عدّت الأورينتيشن');

-- papers: the contract alone or the papers alone do not activate
reset role;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000d1');
insert into profiles (id, role, full_name, phone) values ('00000000-0000-0000-0000-0000000000d1','nurse','ليلى سمير','01155556601');
insert into nurses (id, profile_id, full_name, phone, gender, category, status, zone_ids) values ('10000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000d1','ليلى سمير','01155556601','female','aide','onboarding', array[:cairo]);
select link_applicant_nurse(:'lid', '10000000-0000-0000-0000-0000000000d1');
insert into nurse_documents (nurse_id, kind, file_path) values ('10000000-0000-0000-0000-0000000000d1', 'national_id', 'l/id');
select t.throws($$select review_nurse_docs('10000000-0000-0000-0000-0000000000d1', true)$$, 'الفيش', 'الورق مايتقبلش من غير فيش ولا تأجيل');
select t.lives($$select review_nurse_docs('10000000-0000-0000-0000-0000000000d1', false, 'البطاقة مش واضحة')$$, 'رفض الورق بملاحظة');
select t.eq((:last), 'hiring_docs_rejected', 'وصلها إيه اللي محتاج يتعدل');
select waive_criminal_record('10000000-0000-0000-0000-0000000000d1', 30);
select t.lives($$select review_nurse_docs('10000000-0000-0000-0000-0000000000d1', true)$$, 'الورق اتقبل والفيش متأجل');
select t.eq((select stage::text from applicants where id=:'lid'), 'documents', 'الورق لوحده مايفعّلش (العقد ناقص)');
select t.ok(not nurse_can_take('10000000-0000-0000-0000-0000000000d1', (select id from services where category='aide' limit 1)), 'مفيش شيفتات قبل التفعيل');
select t.login('00000000-0000-0000-0000-0000000000d1');
select accept_contract();
select t.eq((select stage::text from applicants where id=:'lid'), 'accepted', 'العقد كمّل: ليلى اتفعلت لوحدها');
select t.eq((select status::text from nurses where id='10000000-0000-0000-0000-0000000000d1'), 'approved', 'حسابها شغال');
select t.ok((select activated_at is not null from applicants where id=:'lid'), 'تاريخ التفعيل متسجل');
select t.eq((:last), 'hiring_activated', 'وصلتها رسالة التفعيل');
select t.eq((select count(*)::int from net.sent where body->>'event'='hiring_activated' and body->'applicant'->>'phone'='01155556601'), 1, 'رسالة التفعيل مرة واحدة');

-- the postponed criminal record
select t.eq(check_criminal_waivers(), 0, 'التأجيل لسه بعيد: مفيش تذكير');
update nurses set criminal_waived_until = (now() at time zone 'Africa/Cairo')::date + 7 where id='10000000-0000-0000-0000-0000000000d1';
select t.eq(check_criminal_waivers(), 1, 'تذكير قبل ما التأجيل يخلص بأسبوع');
select t.eq((:last), 'hiring_criminal_due', 'رسالة تذكير الفيش');
update nurses set criminal_waived_until = (now() at time zone 'Africa/Cairo')::date - 1 where id='10000000-0000-0000-0000-0000000000d1';
select t.eq(check_criminal_waivers(), 1, 'التأجيل خلص');
select t.eq(check_criminal_waivers(), 0, 'الإيقاف مايتكررش');
select t.eq((select docs_status from nurses where id='10000000-0000-0000-0000-0000000000d1'), 'rejected', 'الطلبات الجديدة وقفت لحد الفيش');
select t.eq((:last), 'hiring_criminal_expired', 'وصلتها رسالة إن الطلبات وقفت');
insert into nurse_documents (nurse_id, kind, file_path) values ('10000000-0000-0000-0000-0000000000d1', 'criminal_record', 'l/fish');
select t.lives($$select submit_my_docs(null, null)$$, 'رفعت الفيش وبعتت');
select t.login(:'admin');
select t.lives($$select review_nurse_docs('10000000-0000-0000-0000-0000000000d1', true)$$, 'الفيش اتقبل');
select t.ok(nurse_can_take('10000000-0000-0000-0000-0000000000d1', (select id from services where category='aide' limit 1)), 'رجعت تستقبل طلبات');
select t.eq(check_criminal_waivers(), 0, 'بعد رفع الفيش: مفيش إيقاف تاني');
select t.eq((select count(*)::int from nurses where id::text like '10000000-0000-0000-0000-00000000000_' and docs_status <> 'approved'), 0, 'الممرضين الشغالين من قبل ماتأثروش');

insert into nurse_documents (nurse_id, kind, file_path) values ('10000000-0000-0000-0000-0000000000d1', 'criminal_record', 'l/fish2');
select t.eq((:last), 'hiring_criminal_uploaded', 'فيش اترفع بعد قبول الورق: الإدارة بتتبلغ');

-- privacy
select t.anon();
set role anon;
select t.eq((select count(*)::int from orientation_sessions), 0, 'زائر مايشوفش جدول الأورينتيشن');
select t.throws(format('select decide_orientation(%L, %L)', :'oid', 'pass'), 'permission', 'زائر مايقدرش يعدّي حد');
reset role;
-- leave the board as the later files expect it
update nurses set status='removed' where id='10000000-0000-0000-0000-0000000000d1';
