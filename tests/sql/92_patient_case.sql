-- The patient's file: what the family writes, what the nurse sees and when, and who opens the ID photo.
\set admin '''00000000-0000-0000-0000-00000000000d'''
\set owner '''00000000-0000-0000-0000-00000000000a'''
\set mona '''00000000-0000-0000-0000-0000000000b1'''
\set karim '''00000000-0000-0000-0000-0000000000b2'''
\set mn '''10000000-0000-0000-0000-000000000001'''
create function pg_temp.book(ph text, kind service_kind) returns uuid language plpgsql as $$ begin
  perform t.anon();
  return (public_book('سلوى', ph, 'الحاج فتحي', 74::smallint, 'male', 'شارع مصدق', (select id from zones where name_ar = 'الجيزة'),
    (select id from services s where s.kind = $2 and active order by id limit 1), now() + interval '30 days', false, null, null, null, null, null, true, 'الدقي', 30.04, 31.23, null, null) ->> 'token')::uuid; end $$;
select pg_temp.book('01033330001', 'shift_12') as tk \gset
select pg_temp.book('01033330002', 'quick') as qk \gset
select id as rid from requests where track_token = :'tk' \gset
select id as qid from requests where track_token = :'qk' \gset

set role anon; select t.anon();
select t.eq(public_case(gen_random_uuid()), null::jsonb, 'لينك غلط: مفيش ملف');
select t.eq(public_case(:'tk') ->> 'id_wanted', 'true', 'شيفت: البطاقة مطلوبة');
select t.eq(public_case(:'qk') ->> 'id_wanted', 'false', 'زيارة سريعة: البطاقة مش مطلوبة');
select t.lives(format('select public_case_save(%L, %L)', :'tk', '{"conditions":["diabetes","heart","made_up"],"history":" سكر من 20 سنة ","surgeries":true,"surgeries_note":"قلب مفتوح 2019","mobility":"bed","weight_kg":"82","wishes":{"gender":"male","traits":["lifting","hacker"],"note":"يكون هادي"}}'), 'الأسرة تكتب الملف من اللينك');
select t.eq((public_case(:'tk') -> 'conditions') @> '["diabetes","heart"]' and jsonb_array_length(public_case(:'tk') -> 'conditions') = 2, true, 'أمراض مش في القايمة مابتتسجلش');
select t.eq(public_case(:'tk') -> 'wishes', '{"gender":"male","traits":["lifting"],"note":"يكون هادي"}'::jsonb, 'المواصفات المطلوبة اتسجلت');
select t.eq(public_case(:'tk') ->> 'weight_kg', '82', 'الوزن اتسجل');
select public_case_save(:'tk', '{"mobility":"wheelchair"}');
select t.eq((public_case(:'tk') ->> 'mobility') || (public_case(:'tk') ->> 'weight_kg') || (public_case(:'tk') ->> 'surgeries_note'), 'wheelchair82قلب مفتوح 2019', 'تعديل حاجة واحدة مايمسحش الباقي');
select public_case_save(:'tk', '{"surgeries":false}');
select t.eq(public_case(:'tk') ->> 'surgeries_note', null, 'مفيش عمليات: التفاصيل بتتشال');
select t.throws(format('select public_case_save(%L, %L)', :'tk', '{"weight_kg":"900"}'), 'الوزن', 'وزن مش منطقي بيترفض');
select t.throws(format('select public_case_save(%L, %L)', :'tk', '{"weight_kg":"abc"}'), 'الوزن', 'وزن مش رقم بيترفض');
select t.throws(format('select public_case_save(%L, %L)', gen_random_uuid(), '{}'), 'مش صحيح', 'لينك غلط مايكتبش');
select t.throws(format($$select case_add_file(%L, 'report', 'x')$$, :'tk'), 'permission', 'زائر: مايسجلش ملف من ورا السيرفر');
select t.eq((select count(*)::int from customer_ids) + (select count(*)::int from request_case), 0, 'زائر: مايقراش البطاقات ولا الملفات');
reset role;

-- files, as our server records them
select case_add_file(:'tk', 'report', '1/a.pdf');
select t.eq(public_case(:'tk') ->> 'reports', '1', 'التقرير الطبي اتسجل');
select case_add_file(:'tk', 'report', '1/' || g) from generate_series(2, 5) g;
select t.throws(format($$select case_add_file(%L, 'report', '1/6')$$, :'tk'), 'الحد الأقصى', 'أكتر من 5 ملفات بيترفض');
select t.throws(format($$select case_add_file(%L, 'id', '1/id.jpg')$$, :'tk'), 'موافقتك', 'بطاقة من غير موافقة بتترفض');
select t.throws(format($$select case_add_file(%L, 'id', '1/id.jpg', true)$$, :'qk'), 'مش محتاجين', 'زيارة سريعة: البطاقة مابتتاخدش');
select case_add_file(:'tk', 'id', '1/id.jpg', true);
select t.eq(case_add_file(:'tk', 'id', '1/id2.jpg', true), '1/id.jpg', 'صورة جديدة: القديمة بترجع عشان تتمسح');
select t.eq((public_case(:'tk') ->> 'id_state') || coalesce(public_case(:'tk') ->> 'path', ''), 'sent', 'الأسرة تشوف إنها وصلت بس');

-- the nurse: only what helps before confirming, the file while the visit is hers, nothing after
delete from offers where request_id = :'rid';
insert into offers (request_id, nurse_id, status, expires_at) values (:'rid', :mn, 'sent', now() + interval '1 hour') returning id as oid \gset
set role authenticated; select t.login(:mona);
select t.eq((select string_agg(k, ',' order by k) from jsonb_object_keys(my_offer_case(:'oid')) k), 'conditions,mobility,weight_kg', 'قبل القبول: الممرض يشوف الحركة والوزن والأمراض بس');
select t.eq((select count(*)::int from request_case), 0, 'الممرض: مايقراش جدول الملفات');
select t.throws('select * from customer_ids', 'permission', 'الممرض: مايقراش البطاقات');
select t.throws(format($$select admin_customer_id(%L, 'open')$$, :'rid'), 'management', 'الممرض: مايفتحش البطاقة');
select t.eq(can_read_case_file('1/a.pdf'), false, 'قبل التأكيد: مايفتحش التقرير الطبي');
select t.login(:karim);
select t.eq(my_offer_case(:'oid'), null::jsonb, 'ممرض تاني: مايشوفش حاجة');
reset role;
insert into visits (request_id, nurse_id, starts_at, ends_at, status) values (:'rid', :mn, now() + interval '30 days', now() + interval '30 days 12 hours', 'confirmed') returning id as vid \gset
set role authenticated; select t.login(:mona);
select t.eq((my_case(:'vid') ->> 'history') || jsonb_array_length(my_case(:'vid') -> 'report_paths'), 'سكر من 20 سنة5', 'ممرض الزيارة: شايف التاريخ المرضي والتقارير');
select t.ok(not (my_case(:'vid') ?| array['wishes', 'id_state']), 'ممرض الزيارة: مايشوفش المواصفات ولا البطاقة');
select t.eq(can_read_case_file('1/a.pdf') and not can_read_case_file('9/other.pdf'), true, 'ممرض الزيارة: يفتح تقرير مريضه بس');
select t.login(:karim);
select t.eq(my_case(:'vid') is null and not can_read_case_file('1/a.pdf'), true, 'زميله: مايشوفش الملف');
reset role; update visits set status = 'completed' where id = :'vid';
set role authenticated; select t.login(:mona);
select t.eq(my_case(:'vid') is null and not can_read_case_file('1/a.pdf'), true, 'بعد ما الزيارة تخلص: الملف بيتقفل');

-- management
select t.login(:admin);
select t.eq((admin_case(:'rid') ->> 'id_state') || (admin_case(:'rid') -> 'wishes' ->> 'gender'), 'sentmale', 'الإدارة: شايفة الملف والمواصفات');
select t.throws('select path from customer_ids', 'permission', 'الإدارة: مكان البطاقة مش مكشوف للمتصفح');
select t.eq(admin_customer_id(:'rid', 'open'), '1/id2.jpg', 'الإدارة: تفتح البطاقة');
select admin_customer_id(:'rid', 'check');
select t.eq(admin_case(:'rid') ->> 'id_checked_by', 'محمد سامح', 'البطاقة اتراجعت، واسم اللي راجعها متسجل');
reset role;
select t.eq((select count(*)::int from activity_log where action = 'customer_id.open' and target = :'rid'), 1, 'كل فتح للبطاقة بيتسجل');
select t.throws(format($$select case_add_file(%L, 'id', '1/id3.jpg', true)$$, :'tk'), 'اتراجعت', 'بعد المراجعة: محدش يبدّل البطاقة');

-- the same patient again: management and the nurse get the last file, the new link does not
select pg_temp.book('01033330001', 'shift_12') as tk2 \gset
update requests set patient_id = (select patient_id from requests where id = :'rid'), created_at = now() + interval '1 second' where track_token = :'tk2';
select t.eq(public_case(:'tk2') ->> 'history', null, 'حجز جديد بنفس الرقم: مايفتحش الملف القديم للي معاه اللينك');
select t.eq(public_case(:'tk2') ->> 'id_state', 'checked', 'عميل راجع: مش بنطلب البطاقة تاني');
select t.login(:admin);
select t.eq((select admin_case(id) ->> 'from_code' from requests where track_token = :'tk2'), (select code::text from requests where id = :'rid'), 'الإدارة: شايفة آخر ملف لنفس المريض ومن أنهي طلب');

-- the setting, closing, deleting
select t.throws('select set_id_photo_mode(false)', 'للمدير', 'زر البطاقة: للمدير بس');
select t.login(:owner); select set_id_photo_mode(false);
select t.eq((public_case(:'tk') ->> 'id_wanted') || (id_photo_mode() ->> 'on') || (admin_case(:'rid') ->> 'id_state'), 'falsefalsechecked', 'المدير وقّفها: مابتتطلبش، والصور القديمة موجودة');
select set_id_photo_mode(true); select t.eq((public_case(:'tk') ->> 'id_wanted') || (public_case(:'qk') ->> 'id_wanted'), 'truefalse', 'المدير شغّلها: الشيفتات الطويلة بس');
update settings set value = '"all"' where key = 'id_photo_for'; select t.eq(public_case(:'qk') ->> 'id_wanted', 'true', 'الإعداد: كل الحجوزات');
delete from requests where track_token = :'tk2';
delete from visits where id = :'vid'; update requests set status = 'cancelled' where id = :'rid'; delete from offers where request_id = :'rid';
select t.throws(format('select public_case_save(%L, %L)', :'tk', '{}'), 'اتقفل', 'طلب مقفول: الملف مايتعدلش');
select t.login(:owner);
select delete_request(:'rid', true) as gone \gset
select t.eq(jsonb_array_length(:'gone'::jsonb -> 'files' -> 'case-files') || '|' || (:'gone'::jsonb -> 'files' -> 'customer-ids' ->> 0), '5|1/id2.jpg', 'المسح النهائي: التقارير والبطاقة بيتمسحوا معاه');
select t.eq((select count(*)::int from request_case where request_id = :'rid') + (select count(*)::int from customer_ids where path = '1/id2.jpg'), 0, 'ومفيش حاجة فاضلة في قاعدة البيانات');
