-- The order journey: next nurses asked automatically, what the nurse sees, arrival time, late, problem, door code.
\set admin '00000000-0000-0000-0000-00000000000d'
\set mona '00000000-0000-0000-0000-0000000000b1'
\set sara '00000000-0000-0000-0000-0000000000b4'
-- a clean schedule: earlier test files left visits on these nurses
update visits set status = 'cancelled' where status not in ('completed', 'cancelled');
update offers set status = 'expired' where status = 'sent';
update settings set value = '1' where key = 'auto_offer_count';
select t.anon();
select public_book('أم علي','01055556666','الحاج علي',68::smallint,'male','شارع النيل، عمارة 9',(select id from zones where name_ar='القاهرة'),3::smallint,date_trunc('hour', now())+interval '30 hours',false,'جرح سكر في القدم',null,null,null,null,true,'الدقي',30.05,31.24,null,null) as b \gset
select (:'b'::jsonb->>'token') as tok \gset
select id as rid from requests where track_token = :'tok' \gset
update patients set diagnosis = 'جرح سكر في القدم' where id = (select patient_id from requests where id = :'rid');
select id as o1, nurse_id as n1 from offers where request_id = :'rid' and status = 'sent' \gset
select profile_id as p1 from nurses where id = :'n1' \gset
select t.eq((select count(*)::int from offers where request_id=:'rid'), 1, 'الجولة الأولى: ممرض واحد حسب الإعداد');
select t.eq((select round(extract(epoch from expires_at - sent_at)/60)::int from offers where id=:'o1'), 60, 'طلب بكرة: مهلة الرد ساعة');
select t.eq((public_track(:'tok')->>'nurse_found')::boolean, false, 'العميل: لسه بندوّر على ممرض');
select t.ok(public_track(:'tok')->>'door_code' is null, 'مفيش كود أمان قبل التأكيد');
-- what the nurse sees before accepting
select t.login(:'p1');
select t.eq((select diagnosis from my_offers() where offer_id=:'o1'), 'جرح سكر في القدم', 'الممرض شايف الحالة قبل ما يوافق');
select t.ok((select distance_km from my_offers() where offer_id=:'o1') < 10, 'الممرض شايف المسافة');
select t.ok((select to_jsonb(x)::text !~ 'شارع النيل|الحاج علي|01055556666' from my_offers() x where offer_id=:'o1'), 'العنوان واسم المريض ورقم الأسرة مش ظاهرين قبل التأكيد');
-- decline: the next one is asked without management
select t.lives(format('select respond_offer(%L, false)', :'o1'), 'الأول يعتذر');
select t.eq((select count(*)::int from offers where request_id=:'rid' and status='sent' and nurse_id <> :'n1'), 1, 'اتبعت للي بعده لوحده');
select t.eq((select status::text from requests where id=:'rid'), 'offered', 'الطلب مارجعش جديد');
select t.eq((select note from visit_events where request_id=:'rid' and type='nurse_declined'), 'others_pending', 'الإدارة ماتتزعجش طالما فيه حد تاني');
-- nobody left: expiry goes back to management
select id as o2, nurse_id as n2 from offers where request_id = :'rid' and status = 'sent' \gset
update offers set sent_at = now() - interval '61 minutes', expires_at = now() - interval '1 minute' where id = :'o2';
select run_offer_timers();
select t.eq((select status::text from requests where id=:'rid'), 'new', 'مفيش حد تاني: الطلب رجع للإدارة');
select t.ok(exists (select 1 from visit_events where request_id=:'rid' and type='offer_expired'), 'الإدارة اتبلغت');
-- a request management sends itself is never re-sent automatically
select t.login(:'admin');
delete from offers where request_id = :'rid';
select send_offer(:'rid', '10000000-0000-0000-0000-000000000001') as o3 \gset
select t.login(:'mona');
select respond_offer(:'o3', false);
select t.eq((select count(*)::int from offers where request_id=:'rid' and status='sent'), 0, 'طلب بعتته الإدارة بنفسها مابيتوزعش لوحده');
-- urgent requests: shorter window, earlier reminder
select t.login(:'admin');
delete from offers where request_id = :'rid';
update requests set urgent = true where id = :'rid';
select send_offer(:'rid', '10000000-0000-0000-0000-000000000001') as o4 \gset
select t.eq((select round(extract(epoch from expires_at - sent_at)/60)::int from offers where id=:'o4'), 20, 'العاجل: مهلة الرد 20 دقيقة');
update offers set sent_at = sent_at - interval '11 minutes', expires_at = expires_at - interval '11 minutes' where id = :'o4';
select run_offer_timers();
select t.ok(exists (select 1 from visit_events where offer_id=:'o4' and type='offer_reminder'), 'العاجل: التذكير في نص المهلة');
-- accepted: what is it waiting for
select t.login(:'mona');
select respond_offer(:'o4', true);
select t.eq((select price_confirmed from my_offers() where offer_id=:'o4'), false, 'بعد الموافقة: مستنيين السعر');
select t.eq((public_track(:'tok')->>'nurse_found')::boolean, true, 'العميل: لقينا ممرض');
select t.ok(public_track(:'tok')->>'nurse' = 'null' or public_track(:'tok')->'nurse' = 'null'::jsonb, 'اسم الممرض مايظهرش قبل التأكيد');
select t.login(:'admin');
select set_request_price(:'rid', 450);
select t.login(:'mona');
select t.eq((select price_confirmed and not deposit_ok from my_offers() where offer_id=:'o4'), true, 'بعد السعر: مستنيين العربون');
select t.login(:'admin');
select waive_deposit(:'rid', 'اختبار');
select t.login(:'mona');
select t.eq((select deposit_ok from my_offers() where offer_id=:'o4'), true, 'بعد العربون: مستنيين تأكيد الإدارة');
select t.login(:'admin');
select confirm_move(:'o4') as vid \gset
-- door code is the same on both sides
select t.login(:'mona');
select t.ok((select door_code ~ '^\d{4}$' from my_visits() where visit_id=:'vid'), 'كود الأمان 4 أرقام');
select t.eq((select door_code from my_visits() where visit_id=:'vid'), public_track(:'tok')->>'door_code', 'نفس الكود عند الممرض والأسرة');
select t.ok((select leave_at < starts_at from my_visits() where visit_id=:'vid'), 'ميعاد النزول المقترح قبل الزيارة');
select t.ok((select to_jsonb(x)::text !~ '01055556666' from my_visits() x where visit_id=:'vid'), 'رقم الأسرة مش ظاهر للممرض');
-- a nurse with a visit at that time is not asked for another
select t.anon();
update settings set value = '3' where key = 'auto_offer_count';
select public_book('أم سمير','01055557777','سمير',50::smallint,'male','عنوان تاني',(select id from zones where name_ar='القاهرة'),3::smallint,date_trunc('hour', now())+interval '30 hours',false,null,null,null,null,null,true,'الدقي',30.05,31.24,null,null) as b5 \gset
select t.ok(not exists (select 1 from offers o join requests r on r.id=o.request_id where r.track_token=(:'b5'::jsonb->>'token')::uuid and o.nurse_id='10000000-0000-0000-0000-000000000001'), 'ممرض عنده زيارة في نفس الوقت مايتبعتلوش');
-- another nurse cannot touch the visit
select t.login(:'sara');
select t.throws(format('select visit_late(%L, 15)', :'vid'), 'مش بتاعتك', 'ممرضة تانية ماتقدرش تأخّر الزيارة');
select t.throws(format('select visit_problem(%L, %L)', :'vid', 'address'), 'مش بتاعتك', 'ممرضة تانية ماتقدرش تبلّغ عنها');
-- on the way: expected arrival; late moves it
select t.login(:'mona');
select nurse_step(:'vid', 'on_the_way', 30.10, 31.24, null);
select t.ok((public_track(:'tok')->>'eta_at')::timestamptz between now() + interval '15 minutes' and now() + interval '40 minutes', 'الوقت المتوقع محسوب من المسافة (حوالي 5.5 كم)');
select t.ok((select note ~ '^\d{1,2}:\d{2} (ص|م)$' from visit_events where visit_id=:'vid' and type='on_the_way'), 'رسالة في الطريق فيها الوقت المتوقع');
select (public_track(:'tok')->>'eta_at')::timestamptz as eta1 \gset
select t.lives(format('select visit_late(%L, 15)', :'vid'), 'الممرضة تبلّغ تأخير 15 دقيقة');
select t.eq((public_track(:'tok')->>'eta_at')::timestamptz, :'eta1'::timestamptz + interval '15 minutes', 'الوقت عند الأسرة زاد 15 دقيقة');
select t.eq((public_track(:'tok')->>'late')::boolean, true, 'الأسرة شايفة إن فيه تأخير');
select t.throws(format('select visit_late(%L, 500)', :'vid'), 'مدة', 'مدة تأخير مش منطقية مرفوضة');
select visit_late(:'vid', 10); select visit_late(:'vid', 10);
select t.throws(format('select visit_late(%L, 10)', :'vid'), '3 مرات', 'بعد 3 مرات لازم يكلم الإدارة');
-- problem: management hears once
select t.lives(format('select visit_problem(%L, %L, %L)', :'vid', 'address', 'الشارع مقفول'), 'مش لاقي العنوان');
select t.throws(format('select visit_problem(%L, %L)', :'vid', 'address'), 'اتبلغت', 'نفس البلاغ مايتكررش في 5 دقايق');
select t.eq((select problem_kind from my_visits() where visit_id=:'vid'), 'address', 'البلاغ ظاهر عند الممرضة');
select nurse_step(:'vid', 'arrived', 30.0501, 31.2401, null);
select t.ok((select problem_kind is null from my_visits() where visit_id=:'vid'), 'البلاغ بيتقفل لما توصل');
select t.eq(public_track(:'tok')->>'visit_status', 'arrived', 'الأسرة شايفة إنها وصلت');
select t.ok(public_track(:'tok')->>'door_code' is not null, 'الكود ظاهر وقت الوصول');
select nurse_step(:'vid', 'started');
select t.ok(public_track(:'tok')->>'door_code' is null, 'الكود بيختفي بعد ما الزيارة تبدأ');
select t.throws(format('select visit_problem(%L, %L)', :'vid', 'no_answer'), 'الطوارئ', 'بعد البداية: الطوارئ بس');
-- moving a session to another nurse changes the code
select door_code as c1 from visits where id=:'vid' \gset
update visits set status='confirmed', door_code='0000' where id=:'vid';
update visits set nurse_id='10000000-0000-0000-0000-000000000004' where id=:'vid';
select t.ok((select door_code <> '0000' and eta_at is null from visits where id=:'vid'), 'تبديل الممرض بيغيّر الكود');
-- package: tracking follows the current session, not the last one
update requests set sessions = 3 where id=:'rid';
insert into visits (request_id, nurse_id, starts_at, ends_at, status, nurse_amount, session_no)
  select request_id, nurse_id, starts_at + make_interval(days => i), ends_at + make_interval(days => i), 'confirmed', 100, i + 1 from visits, generate_series(1,2) i where id=:'vid';
select t.eq((public_track(:'tok')->>'session_no')::int, 1, 'الباقة: المتابعة على الجلسة الجاية');
update visits set status='completed' where id=:'vid';
select t.eq((public_track(:'tok')->>'session_no')::int, 2, 'بعد أول جلسة: المتابعة على التانية');
-- visitors
select t.anon();
select t.throws(format('select visit_late(%L, 15)', :'vid'), 'مش بتاعتك|permission', 'زائر مايقدرش يسجل تأخير');
