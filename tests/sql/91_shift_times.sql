-- Start and end of every service: shifts counted from the real start, early closing, the next day of a package, corrections
\set admin '00000000-0000-0000-0000-00000000000d'
\set karim '00000000-0000-0000-0000-0000000000b2'
\set mona '00000000-0000-0000-0000-0000000000b1'
\set kn '10000000-0000-0000-0000-000000000002'

create or replace function pg_temp.queued(k text, v uuid) returns boolean language plpgsql as $$
begin
  perform t.login('00000000-0000-0000-0000-00000000000d');
  return exists (select 1 from jsonb_array_elements(admin_queue() -> 'items') x where x ->> 'kind' = k and x ->> 'ref' = v::text);
end $$;
-- a confirmed request for كريم, first session at the given time
create or replace function pg_temp.shift(ph text, svc int, at timestamptz, pkg text default null) returns uuid language plpgsql as $$
declare b jsonb; r uuid; o uuid;
begin
  perform t.anon();
  b := public_book('عميل ' || ph, ph, 'مريض ' || ph, 60::smallint, 'male', 'شارع الهرم', (select id from zones where name_ar = 'الجيزة'), svc::smallint, now() + interval '1 hour', false,
                   null, null, null, null, null, true, 'الهرم', 30.04, 31.23, null, (select id from packages where slug = pkg));
  perform t.login('00000000-0000-0000-0000-00000000000d');
  select id into r from requests where track_token = (b ->> 'token')::uuid;
  update requests set payment_status = 'waived', scheduled_at = at where id = r;
  insert into offers (request_id, nurse_id, status) values (r, '10000000-0000-0000-0000-000000000002', 'accepted') returning id into o;
  update requests set status = 'nurse_accepted' where id = r;
  return confirm_move(o);
end $$;
create or replace function pg_temp.go(v uuid) returns void language plpgsql as $$
begin
  perform t.login('00000000-0000-0000-0000-0000000000b2');
  perform nurse_step(v, 'on_the_way', 30.04, 31.23); perform nurse_step(v, 'arrived', 30.04, 31.23); perform nurse_step(v, 'started');
end $$;
create or replace function pg_temp.report(v uuid) returns uuid language sql as $$
  select submit_visit_report(v, '{"pulse": 80}', '[]', 'تمام', '{}', 'stable')
$$;
update visits set status = 'cancelled' where nurse_id = :'kn' and status not in ('completed', 'cancelled', 'no_show');

-- 1. a 12-hour shift that started 40 minutes late
select pg_temp.shift('01099900001', 8, now() - interval '40 minutes') a \gset
select pg_temp.go(:'a');
select t.ok((select started_at is not null and due_at = started_at + interval '12 hours' from visits where id = :'a'), 'الشيفت بيخلص 12 ساعة من البداية الفعلية');
select t.ok((select ends_at = starts_at + interval '12 hours' from visits where id = :'a'), 'وميعاد الحجز نفسه مابيتغيرش');
select pg_temp.report(:'a');
select t.throws(format('select complete_visit(%L)', :'a'), 'اختار سبب الإنهاء بدري', 'مايتقفلش بدري من غير سبب');
select t.throws(format('select complete_visit(%L, %L)', :'a', 'zzz'), 'اختار سبب', 'سبب مش معروف: لأ');
select t.throws(format('select complete_visit(%L, %L)', :'a', 'other'), 'اكتب سبب', 'سبب تاني لازم يتكتب');
select complete_visit(:'a', 'hospital', 'نزل العناية');
select t.eq((select status::text || end_reason from visits where id = :'a'), 'completedhospital', 'بسبب: بيتقفل والسبب متسجل');
select t.ok((select ended_at is not null and ended_at < due_at from visits where id = :'a'), 'وقت النهاية الفعلي متسجل');
select t.ok((select note like '%المريض اتنقل المستشفى: نزل العناية' from visit_events where visit_id = :'a' and type::text = 'shift_early'), 'والإدارة بيوصلها السبب');
select t.ok(pg_temp.queued('shift_early', :'a'), 'وبيظهر في قايمة الإدارة');
select t.eq((select nurse_amount from visits where id = :'a'), (select r.nurse_amount from requests r join visits v on v.request_id = r.id where v.id = :'a'), 'المبلغ مابيتغيرش لوحده');
select close_shift_early(:'a');
select t.ok(not pg_temp.queued('shift_early', :'a'), 'بعد المتابعة بيتشال من القايمة');
select t.login(:'karim');
select t.throws(format('select close_shift_early(%L)', :'a'), 'Only management', 'الممرض مايشيلش التنبيه');
select t.throws(format('select set_visit_times(%L, now() - interval ''12 hours'', now())', :'a'), 'Only management', 'ولا يعدّل الوقت');

-- 2. a full shift, and the times the family and the nurse see
select pg_temp.shift('01099900002', 8, now()) b \gset
select pg_temp.go(:'b');
update visits set starts_at = now() - interval '12 hours', ends_at = now(), started_at = now() - interval '11 hours 50 minutes', due_at = now() + interval '10 minutes' where id = :'b';
select t.ok((public_track((select track_token from requests r join visits v on v.request_id = r.id where v.id = :'b')) ->> 'due_at') is not null, 'الأسرة شايفة الشيفت بيخلص إمتى');
select run_visit_timers();
select t.ok(not exists (select 1 from visit_events where visit_id = :'b' and type::text = 'shift_time_up'), 'قبل الوقت: مفيش تنبيه');
update visits set due_at = now() - interval '1 minute' where id = :'b';
select run_visit_timers(); select run_visit_timers();
select t.eq((select count(*)::int from visit_events where visit_id = :'b' and type::text = 'shift_time_up'), 1, 'الوقت خلص: تنبيه واحد للممرض');
select t.ok(not pg_temp.queued('not_closed', :'b'), 'لسه خلصان: مش في القايمة');
update visits set due_at = now() - interval '31 minutes' where id = :'b';
select t.ok(pg_temp.queued('not_closed', :'b'), 'بعد نص ساعة من غير قفل: بيظهر للإدارة');
update visits set due_at = now() + interval '10 minutes' where id = :'b';
select t.login(:'karim');
select pg_temp.report(:'b');
select t.lives(format('select complete_visit(%L)', :'b'), 'قبل النهاية بـ 10 دقايق: بيتقفل عادي من غير سبب');
select t.ok((select end_reason is null and ended_at is not null from visits where id = :'b'), 'ومش محسوب بدري');
select t.ok((select ended_at is not null and started_at is not null from my_visits(true) where visit_id = :'b'), 'الممرض شايف البداية والنهاية');
select t.ok((public_track((select track_token from requests r join visits v on v.request_id = r.id where v.id = :'b')) #>> '{reports,0,ended_at}') is not null, 'والأسرة شايفاهم في التقرير');

-- 3. a short visit: times are kept, no reason asked
select pg_temp.shift('01099900003', 1, now()) c \gset
select pg_temp.go(:'c');
select pg_temp.report(:'c');
select t.lives(format('select complete_visit(%L)', :'c'), 'الخدمة السريعة بتتقفل من غير سبب');
select t.ok((select started_at is not null and ended_at is not null and due_at is null from visits where id = :'c'), 'ووقتها متسجل');

-- 4. a 24-hour package: one shift per day, and the nurse carries on without leaving
select pg_temp.shift('01099900004', 9, now() - interval '24 hours', 'home-shift-24-week') d1 \gset
select t.eq((select count(*)::int from visits where request_id = (select request_id from visits where id = :'d1')), 7, 'باقة أسبوع = 7 شيفتات');
select id d2 from visits where request_id = (select request_id from visits where id = :'d1') and session_no = 2 \gset
select pg_temp.go(:'d1');
select t.throws(format('select continue_shift(%L)', :'d2'), 'مش هينفع', 'مايكملش قبل ما يقفل اللي قبله');
update visits set started_at = now() - interval '23 hours 55 minutes', due_at = now() + interval '5 minutes' where id = :'d1';
select run_visit_timers();
select t.ok(not exists (select 1 from visit_events where visit_id = :'d2' and type::text = 'not_moving'), 'وهو جوه عند المريض محدش يسأله اتحركت ليه');
select t.ok(not pg_temp.queued('not_moving', :'d2'), 'ولا الإدارة بيظهرلها تنبيه');
select t.login(:'karim');
select pg_temp.report(:'d1');
select complete_visit(:'d1');
select t.ok((select can_continue from my_visits() where visit_id = :'d2'), 'بيظهرله يكمل على اليوم اللي بعده');
select t.login(:'mona');
select t.throws(format('select continue_shift(%L)', :'d2'), 'مش بتاعتك', 'ممرض تاني مايكملش مكانه');
select t.login(:'karim');
select continue_shift(:'d2');
select t.ok((select b.status = 'started' and b.started_at = a.ended_at and b.due_at = b.starts_at + interval '24 hours' from visits a, visits b where a.id = :'d1' and b.id = :'d2'), 'اليوم الجديد بدأ من نهاية اللي قبله ومواعيد الباقة ثابتة');
select t.eq((select count(*)::int from visits where request_id = (select request_id from visits where id = :'d1') and status = 'confirmed'), 5, 'وباقي الأيام مستنية');
select t.throws(format('select continue_shift(%L)', :'d2'), 'مش هينفع', 'مرتين: لأ');
-- closed early: the nurse left, so the next day starts the normal way
select pg_temp.report(:'d2');
select complete_visit(:'d2', 'nurse');
update visits set starts_at = now() where request_id = (select request_id from visits where id = :'d1') and session_no = 3;
select t.ok(not (select can_continue from my_visits() where session_no = 3 and request_code = (select r.code from requests r join visits v on v.request_id = r.id where v.id = :'d1')), 'خلص بدري ومشي: اليوم اللي بعده بخطواته العادية');

-- 5. management closes for a nurse who forgot, then corrects the times
select pg_temp.shift('01099900005', 6, now() - interval '20 hours') e \gset
select pg_temp.go(:'e');
update visits set started_at = now() - interval '20 hours', due_at = now() - interval '8 hours' where id = :'e';
select t.login(:'admin');
select complete_visit(:'e');
select t.ok((select ended_at = due_at and end_reason is null from visits where id = :'e'), 'قفل الإدارة: النهاية هي نهاية الشيفت مش وقت القفل');
select t.throws(format('select set_visit_times(%L, now() - interval ''5 hours'', now() - interval ''6 hours'')', :'e'), 'بعد البداية', 'نهاية قبل البداية: لأ');
select t.throws(format('select set_visit_times(%L, now() - interval ''5 hours'', now() + interval ''1 hour'')', :'e'), 'مايعديش دلوقتي', 'نهاية في المستقبل: لأ');
select set_visit_times(:'e', now() - interval '19 hours', now() - interval '7 hours');
select t.ok((select ended_at - started_at = interval '12 hours' and due_at = ended_at from visits where id = :'e'), 'تعديل الوقت بيتحفظ');
select t.ok(exists (select 1 from visit_events where visit_id = :'e' and type::text = 'times_edited' and note like '%وكان من%'), 'والقديم متسجل في السجل');
update visits set status = 'cancelled' where nurse_id = :'kn' and status not in ('completed', 'cancelled', 'no_show');
