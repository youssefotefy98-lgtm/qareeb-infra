-- Finding nurses and keeping them: referral links, the source report, who needs a call, the monthly question, where we are short.
\set admin '00000000-0000-0000-0000-00000000000d'
\set mona '00000000-0000-0000-0000-0000000000b1'
\set n1 '10000000-0000-0000-0000-000000000001'
select id as cairo from zones where name_ar='القاهرة' \gset
select code as mcode from nurses where id=:'n1' \gset
select t.anon();
select (public_apply('رحاب سعد محمد','01155557701','female','aide',null,null,2::smallint,'{}',array[:cairo]::smallint[],'شبرا','',null,'referral:'||:'mcode'))->>'token' as r1 \gset
select public_apply('علاء نبيل','01155557702','male','aide',null,null,2::smallint,'{}',array[:cairo]::smallint[],'شبرا','',null,:'mcode') \g /dev/null
select public_apply('سماح علي','01155557703','female','aide',null,null,2::smallint,'{}',array[:cairo]::smallint[],'شبرا','',null,'fb-group:nurses-giza') \g /dev/null
select public_apply('وليد حسن','01155557704','male','aide',null,null,2::smallint,'{}',array[:cairo]::smallint[],'شبرا','',null,'referral:99999999') \g /dev/null
select t.eq((select count(*)::int from applicants where referred_by=:'n1'), 2, 'لينك الترشيح بيتسجل باسم الممرضة، بالكود لوحده أو كامل');
select t.ok((select source='referral:99999999' and referred_by is null from applicants where phone='01155557704'), 'كود غلط مايوقفش التقديم');
select t.throws('select * from team_care()', 'management', 'زائر مايشوفش متابعة الفريق');
select t.throws('select * from hiring_sources()', 'management', 'زائر مايشوفش المصادر');
select t.throws('select * from team_capacity()', 'management', 'زائر مايشوفش النقص');

select t.login(:'mona');
select t.eq((select jsonb_array_length(my_referrals()->'people')), 2, 'الممرضة بتشوف اللي رشحتهم');
select t.ok((select my_referrals()::text not like '%سعد%' and my_referrals()::text not like '%0115555%'), 'من غير اسم العيلة ولا الموبايل');
select t.throws(format('select log_nurse_contact(%L)', :'n1'), 'management', 'الممرضة ماتسجلش مكالمة');
select t.throws('select * from team_care()', 'management', 'الممرضة ماتشوفش متابعة الفريق');

-- a clean nurse with controlled history
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000c9', 'care@test');
insert into profiles (id, role, full_name, phone) values ('00000000-0000-0000-0000-0000000000c9', 'nurse', 'دينا', '01155557799');
insert into nurses (id, profile_id, full_name, phone, gender, category, status, docs_status, zone_ids, contract_accepted_at, created_at)
  values ('10000000-0000-0000-0000-0000000000c9', '00000000-0000-0000-0000-0000000000c9', 'دينا', '01155557799', 'female', 'aide', 'approved', 'approved', array[:cairo]::smallint[], now(), now() - interval '8 days');
\set dina '10000000-0000-0000-0000-0000000000c9'
\set why 'select reasons from team_care() where nurse_id = ''10000000-0000-0000-0000-0000000000c9'''
select id as rq from requests order by created_at limit 1 \gset
select t.login(:'admin');
select t.eq((:why), array['no_first'], 'اتفعلت من أسبوع ومفيش أول زيارة');
select log_nurse_contact(:'dina', array['no_first'], 'مستنية طلب قريب') \g /dev/null
select t.eq((:why), '{}'::text[], 'بعد المكالمة بتخرج من القايمة');
select t.eq((select contact_note from team_care() where nurse_id=:'dina'), 'مستنية طلب قريب', 'ملاحظة المكالمة محفوظة');
update nurse_contacts set at = now() - interval '15 days' where nurse_id=:'dina';
select t.eq((:why), array['no_first'], 'بعد 14 يوم بترجع لو المشكلة لسه موجودة');
insert into visits (request_id, nurse_id, starts_at, ends_at, status) values (:'rq', :'dina', now() - interval '2 days', now() - interval '47 hours', 'completed');
select t.eq((:why), array['first_visit'], 'خلصت أول زيارة: نسألها عملت إيه');
update visits set starts_at = now() - interval '20 days' where nurse_id=:'dina';
select t.eq((:why), array['drifting'], 'سكتت أسبوعين ومن غير أيام: ممكن تكون بتسيبنا');
insert into availability (nurse_id, day, quick) values (:'dina', (now() at time zone 'Africa/Cairo')::date + 1, true);
select t.eq((:why), array['idle'], 'سجلت أيام ومفيش شغل: التقصير من عندنا');
insert into visits (request_id, nurse_id, starts_at, ends_at, status) values (:'rq', :'dina', now() + interval '1 day', now() + interval '25 hours', 'confirmed');
select t.eq((:why), '{}'::text[], 'عندها زيارة جاية: مفيش داعي');

-- monthly question
select t.login('00000000-0000-0000-0000-0000000000c9');
select t.ok(not my_pulse_due(), 'السؤال مايظهرش قبل 3 زيارات');
select t.throws('select submit_pulse(9)', 'وصلنا', 'ماينفعش رد قبل ميعاده');
insert into visits (request_id, nurse_id, starts_at, ends_at, status)
  select :'rq', :'dina', now() - interval '30 days' - i * interval '1 day', now() - interval '29 days' - i * interval '1 day', 'completed' from generate_series(1, 2) i;
select t.ok(my_pulse_due(), 'السؤال بيظهر بعد 3 زيارات');
select t.throws('select submit_pulse(11)', 'من 0', 'رقم بره المدى مرفوض');
select t.lives($$select submit_pulse(4, ' المشاوير بعيدة ')$$, 'الرد بيتسجل');
select t.throws('select submit_pulse(9)', 'وصلنا', 'رد واحد كل 30 يوم');
set role authenticated;
select t.eq((select count(*)::int from nurse_pulse), 0, 'الممرضة ماتقراش ردود حد');
select t.throws($$insert into nurse_pulse (nurse_id, score) values ('10000000-0000-0000-0000-0000000000c9', 10)$$, 'denied|row-level', 'مفيش كتابة مباشرة');
reset role;
select t.login(:'admin');
select t.eq((:why), array['unhappy'], 'تقييم 4 من 10 بيطلع للإدارة');
select t.eq((select pulse_comment from team_care() where nurse_id=:'dina'), 'المشاوير بعيدة', 'وتعليقها معاه');
select log_nurse_contact(:'dina') \g /dev/null
select t.eq((:why), '{}'::text[], 'بعد المكالمة بيتقفل');

-- turned down twice for the pay
update nurse_contacts set at = now() - interval '20 days' where nurse_id=:'dina';
update nurse_pulse set at = now() - interval '25 days' where nurse_id=:'dina';
insert into offers (request_id, nurse_id, status, decline_reason) select id, :'dina', 'declined', 'pay' from requests order by created_at limit 2;
select t.eq((:why), array['pay'], 'رفضت مرتين عشان المبلغ');

-- a stopped nurse is in no list
update nurses set status = 'banned' where id=:'dina';
select t.eq((select count(*)::int from team_care() where nurse_id=:'dina'), 0, 'الموقوف مش في المتابعة');
update nurses set status = 'approved' where id=:'dina';

select t.eq((select count(*)::int from pg_constraint where contype='f' and conrelid='applicants'::regclass and confrelid='nurses'::regclass), 1, 'ربط واحد بس بين المتقدم والممرض، عشان شاشة التوظيف تفتح');

-- sources
update applicants set stage='accepted', activated_at=now(), nurse_id=:'dina' where token=:'r1';
select t.eq((select applied || '/' || activated || '/' || five_visits || '/' || still_working from hiring_sources() where source='referral'), '3/1/0/1', 'الترشيحات: كام قدّم وكام كمّل');
select t.eq((select applied from hiring_sources() where source='fb-group'), 1, 'الجروبات بتتجمع مع بعض');
select t.eq((select sum(applied)::int from hiring_sources()), (select count(*)::int from applicants where created_at > now() - interval '90 days'), 'مفيش تقديم ضايع من الحساب');

-- capacity
select t.ok((select ready >= 5 and women >= 4 from team_capacity() where zone='القاهرة' and category='aide'), 'أي فئة تقدر تعمل شغل المساعد');
select t.ok((select ready from team_capacity() where zone='القاهرة' and category='specialist') < (select ready from team_capacity() where zone='القاهرة' and category='aide'), 'شغل الأخصائي للأخصائي بس');
