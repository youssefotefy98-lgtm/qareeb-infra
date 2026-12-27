-- What the guarantee promises really happens, readings alert only after a doctor's approval, and booking from abroad.
\set admin '00000000-0000-0000-0000-00000000000d'
\set mona '00000000-0000-0000-0000-0000000000b1'
\set sara '00000000-0000-0000-0000-0000000000b4'
update visits set status = 'cancelled' where status not in ('completed', 'cancelled');
select id as nm from nurses where profile_id = :'mona' \gset
select id as ns from nurses where profile_id = :'sara' \gset
create function pg_temp.kinds(k text) returns int language sql as $$ select count(*)::int from jsonb_array_elements(admin_queue()->'items') i where i->>'kind' = k $$;
grant execute on function pg_temp.kinds(text) to public;

-- ---- papers ----
create temp table keep as select * from nurse_documents where nurse_id = :'nm';
grant select on keep to authenticated;
delete from nurse_documents where nurse_id = :'nm';
insert into nurse_documents (nurse_id, kind, file_path) values (:'nm', 'criminal_record', 'x/c.jpg');
select t.login(:'admin');
select t.throws(format('select review_nurse_docs(%L, true)', :'nm'), 'البطاقة', 'مفيش موافقة من غير البطاقة');
insert into nurse_documents (nurse_id, kind, file_path) values (:'nm', 'national_id', 'x/i.jpg');
select t.throws(format('select review_nurse_docs(%L, true)', :'nm'), 'كارنيه', 'ولا من غير كارنيه النقابة');
select category as cat from nurses where id = :'nm' \gset
update nurses set category = 'aide' where id = :'nm';
select t.lives(format('select review_nurse_docs(%L, true)', :'nm'), 'مساعد التمريض البطاقة تكفيه');
update nurses set category = :'cat' where id = :'nm';
insert into nurse_documents (nurse_id, kind, file_path) values (:'nm', 'syndicate_card', 'x/s.jpg');
select t.throws(format('select review_nurse_docs(%L, true)', :'nm'), 'المؤهل', 'ولا من غير الترخيص والمؤهل');
insert into nurse_documents (nurse_id, kind, file_path) values (:'nm', 'license', 'x/l.jpg'), (:'nm', 'qualification', 'x/q.jpg');
select t.lives(format('select review_nurse_docs(%L, true)', :'nm'), 'الممرض بورقه كامل يتوافق عليه');
delete from nurse_documents where nurse_id = :'nm';
insert into nurse_documents select * from keep;

-- ---- abroad ----
create function pg_temp.book(p_phone text, p_local text, p_lname text default 'خالد') returns jsonb language sql as $$
  select public_book(p_customer_name => 'سمير', p_phone => p_phone, p_patient_name => 'والدة سمير', p_age => 70::smallint, p_gender => 'female', p_address => 'شارع مصدق، عمارة 9',
    p_zone => (select id from zones where name_ar = 'القاهرة'), p_service => 3::smallint, p_scheduled_at => date_trunc('hour', now()) + interval '30 hours', p_accept_terms => true,
    p_district => 'الدقي', p_lat => 30.05, p_lng => 31.24, p_local_name => p_lname, p_local_phone => p_local) $$;
select t.anon();
select t.throws($$select pg_temp.book('+966501234567', null)$$, 'حد في مصر', 'رقم بره مصر محتاج حد في مصر');
select t.throws($$select pg_temp.book('+966501234567', '0221234')$$, 'اللي في مصر مش صحيح', 'ورقمه لازم يبقى صحيح');
select t.throws($$select pg_temp.book('966501234567', '01011112222')$$, 'مش صحيح', 'من غير + أو 00 مش مفهوم');
select t.throws($$select pg_temp.book('+20101234', '01011112222')$$, 'مش صحيح', 'رقم مصري ناقص مايعديش كأنه أجنبي');
select pg_temp.book('00966 50 123 4567', '+20 101 111 2222') as b \gset
select t.eq((select c.phone || '|' || r.local_name || '|' || r.local_phone from requests r join customers c on c.id = r.customer_id where r.track_token = (:'b'::jsonb->>'token')::uuid), '+966501234567|خالد|01011112222', 'رقم بره مصر ورقم اللي في مصر متسجلين');
select pg_temp.book('+966 50 123 4567', '01011112222') is not null as again \gset
select t.eq((select count(*)::int from customers where phone = '+966501234567'), 1, 'نفس الرقم بأي كتابة عميل واحد');
select t.eq((select count(*)::int from pg_proc where proname = 'public_book'), 1, 'نسخة واحدة من دالة الحجز');
select t.ok(has_function_privilege('anon', 'public_book'::regproc::oid, 'execute') and has_function_privilege('service_role', 'public_book'::regproc::oid, 'execute'), 'الموقع والبوت يقدروا يحجزوا');
select public_book('أم علي','+20 100 777 6666','علي',30::smallint,'male','شارع مصدق، عمارة 9',(select id from zones where name_ar='القاهرة'),3::smallint,date_trunc('hour', now())+interval '40 hours',false,null,null,null,null,null,true,'الدقي',30.05,31.24,null,null) as e \gset
select t.eq((select c.phone from requests r join customers c on c.id = r.customer_id where r.track_token = (:'e'::jsonb->>'token')::uuid), '01007776666', 'والرقم المصري زي ما كان');

-- ---- the nurse drops out ----
select (:'b'::jsonb->>'token') as tok \gset
select id as rid from requests where track_token = :'tok' \gset
delete from offers where request_id = :'rid';
update requests set status = 'confirmed', price_confirmed_at = now(), total = 400, unit_price = 400, paid_amount = 400 where id = :'rid';
insert into visits (request_id, nurse_id, starts_at, ends_at, status, session_no) values (:'rid', :'nm', now() + interval '1 hour', now() + interval '2 hours', 'on_the_way', 1) returning id as v1 \gset
select t.eq((refund_quote(:'rid')->>'fee')::numeric > 0, true, 'الممرض في الطريق: الإلغاء العادي عليه مشوار');
select t.login(:'mona'); set role authenticated;
select visit_problem(:'v1', 'cannot_go', 'العربية عطلت');
reset role; select t.anon();
select t.eq((select status::text || (nurse_out_at is not null) from visits where id = :'v1'), 'confirmedtrue', 'الممرض اعتذر في الطريق: الزيارة رجعت مستنية');
select t.eq((select count(*)::int from net.sent where body::jsonb->>'event' = 'nurse_out' and body::jsonb->'request'->>'id' = :'rid'), 1, 'والأسرة اتبلغت مرة واحدة');
select public_track(:'tok') as tr \gset
select t.eq(:'tr'::jsonb->>'nurse_out', 'true', 'وصفحة المتابعة عارفة');
select t.ok(:'tr'::jsonb->'nurse' = 'null'::jsonb and :'tr'::jsonb->'door_code' = 'null'::jsonb, 'ومش بتقول إن الممرض جاي');
select t.eq(:'tr'::jsonb->>'can_cancel', 'true', 'ويقدر يلغي من الصفحة');
select t.eq((:'tr'::jsonb->'cancel_quote'->>'refund')::numeric, 400::numeric, 'من غير أي رسوم');
select t.login(:'admin'); set role authenticated;
select open_sessions(:'v1');
reset role;
select t.eq((select count(*)::int from visit_events where visit_id = :'v1' and type = 'nurse_out'), 1, 'عرضها على الممرضين مايبلغش الأسرة مرة تانية');
update visits set nurse_id = :'ns' where id = :'v1';
select t.ok((select nurse_out_at is null from visits where id = :'v1'), 'أول ما ممرض تاني ياخدها الحالة ترجع عادية');
select t.eq(public_track(:'tok')->>'nurse_out', 'false', 'وصفحة المتابعة كمان');
-- a package after 14 days: no "single session price" penalty while we have no nurse
update requests set created_at = now() - interval '20 days', sessions = 3, total = 900, unit_price = 300, single_price = 400, paid_amount = 900 where id = :'rid';
insert into visits (request_id, nurse_id, starts_at, ends_at, status, session_no) values (:'rid', :'ns', now() - interval '3 days', now() - interval '71 hours', 'completed', 0);
select t.eq((refund_quote(:'rid')->>'refund')::numeric, 500::numeric, 'إلغاء باقة عادي بعد 14 يوم');
select t.login(:'sara'); select visit_problem(:'v1', 'cannot_go'); select t.anon();
select t.eq((refund_quote(:'rid')->>'refund')::numeric, 600::numeric, 'ولو الممرض هو اللي اعتذر: الجلسات اللي خلصت بس بسعر الباقة');

-- ---- readings ----
\set lim '{"sys_max":180,"sys_min":90,"dia_max":110,"sugar_max":300,"sugar_min":70,"spo2_min":92,"temp_max":38.5}'
select t.eq(readings_out_of_range('{"bp":"130/80","sugar":140,"pulse":200}', :'lim'), null, 'القراءات جوه الحدود، والنبض مالوش حد');
select t.eq(readings_out_of_range('{"bp":"19/11","sugar":60}', :'lim'), 'الضغط 190/110، السكر 60', 'الضغط المكتوب 19/11 يتفهم 190/110');
select t.eq(readings_out_of_range('{"bp":"١٣٠/١١٥","temp":39,"spo2":88}', :'lim'), 'الضغط 130/115، الحرارة 39، الأكسجين 88', 'والأرقام العربي');
select t.eq(readings_out_of_range('{"bp":"مش راضي يقيس","sugar":""}', :'lim'), null, 'كلام مش أرقام مايعملش تنبيه');
insert into visits (request_id, nurse_id, starts_at, ends_at, status, session_no) values (:'rid', :'nm', now(), now(), 'started', 2) returning id as v2 \gset
select t.login(:'mona');
select submit_visit_report(p_visit => :'v2', p_vitals => '{"sugar":400}', p_condition => 'stable');
select t.ok((select reading_alert_at is null from visits where id = :'v2'), 'من غير حدود معتمدة: مفيش تنبيه');
update settings set value = :'lim'::jsonb where key = 'vital_limits';
select submit_visit_report(p_visit => :'v2', p_vitals => '{"sugar":400}', p_condition => 'stable');
select t.ok((select reading_alert_at is null from visits where id = :'v2'), 'حدود من غير اسم الدكتور: برضه مفيش تنبيه');
update settings set value = :'lim'::jsonb || '{"approved_by":"د. تجربة"}' where key = 'vital_limits';
select submit_visit_report(p_visit => :'v2', p_vitals => '{"sugar":400}', p_condition => 'stable');
select submit_visit_report(p_visit => :'v2', p_vitals => '{"sugar":410}', p_condition => 'stable');
select t.eq((select count(*)::int from visit_events where visit_id = :'v2' and type = 'reading_alert'), 1, 'بعد الاعتماد: تنبيه واحد للزيارة');
select t.eq((select reading_alert from visits where id = :'v2'), 'السكر 410', 'وفيه آخر قراءة');
select t.throws(format('select close_reading_alert(%L)', :'v2'), 'Only management', 'الممرض مايقفلوش');
select t.login(:'admin'); set role authenticated;
select t.eq(pg_temp.kinds('reading_alert'), 1, 'ظاهر في محتاج منك دلوقتي');
select close_reading_alert(:'v2');
select t.eq(pg_temp.kinds('reading_alert'), 0, 'ويتشال بعد المتابعة');
reset role;
insert into visits (request_id, nurse_id, starts_at, ends_at, status, session_no) values (:'rid', :'nm', now(), now(), 'started', 3) returning id as v3 \gset
select t.login(:'mona');
select submit_visit_report(p_visit => :'v3', p_vitals => '{"sugar":420}', p_condition => 'urgent');
select t.eq((select string_agg(type::text, ',') from visit_events where visit_id = :'v3'), 'patient_urgent', 'الحالة العاجلة تنبيه واحد مش اتنين');
update settings set value = '{"sugar_max":"غلط","approved_by":"د"}' where key = 'vital_limits';
select t.lives(format($$select submit_visit_report(p_visit => %L, p_vitals => '{"sugar":420}', p_condition => 'stable')$$, :'v3'), 'حدود مكتوبة غلط ماتمنعش حفظ التقرير');
update settings set value = '{}' where key = 'vital_limits';

-- ---- google ----
select t.anon(); set role anon;
select t.ok(public_contact()->'review_url' = 'null'::jsonb, 'لينك جوجل فاضي لحد ما يتسجل');
select t.throws('select mark_nurse_out(array[]::uuid[])', 'permission', 'الزائر مايقدرش يعلّم إن ممرض اعتذر');
reset role;
update settings set value = '"javascript:alert(1)"' where key = 'google_review_url';
select t.ok(public_contact()->'review_url' = 'null'::jsonb, 'ولينك مش https مايظهرش');
update settings set value = '"https://g.page/r/test/review"' where key = 'google_review_url';
select t.eq(public_contact()->>'review_url', 'https://g.page/r/test/review', 'ويظهر لما يتسجل');
update settings set value = '""' where key = 'google_review_url';
