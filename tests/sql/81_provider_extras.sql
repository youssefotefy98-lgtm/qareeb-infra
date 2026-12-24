-- Provider app extras: decline reasons, the patient's last visits, earnings visit by visit.
\set admin '00000000-0000-0000-0000-00000000000d'
\set mona '00000000-0000-0000-0000-0000000000b1'
\set sara '00000000-0000-0000-0000-0000000000b4'
update visits set status = 'cancelled' where status not in ('completed', 'cancelled');
update offers set status = 'expired' where status = 'sent';
select id as nm from nurses where profile_id = :'mona' \gset
select id as ns from nurses where profile_id = :'sara' \gset
select t.anon();
select public_book('أم سيد','01077778888','الحاج سيد',70::smallint,'male','شارع فيصل، عمارة 2',(select id from zones where name_ar='القاهرة'),3::smallint,date_trunc('hour', now())+interval '50 hours',false,null,null,null,null,null,true,'الدقي',30.05,31.24,null,null) as b \gset
select id as rid, (scheduled_at at time zone 'Africa/Cairo')::date as d from requests where track_token = (:'b'::jsonb->>'token')::uuid \gset
select t.login(:'admin');
delete from offers where request_id = :'rid';
update requests set status = 'new' where id = :'rid';
insert into availability (nurse_id, day, quick, quick_slots) values (:'nm', :'d', true, '{morning,evening,night}')
  on conflict (nurse_id, day) do update set quick = true, quick_slots = excluded.quick_slots;
select send_offer(:'rid', :'nm') as o1 \gset
select t.login(:'sara');
select t.throws(format('select respond_offer(%L, false, ''far'')', :'o1'), 'Not your request', 'ماحدش يرد مكان حد');
select t.login(:'mona');
select t.lives(format('select respond_offer(%L, false, ''day'')', :'o1'), 'اعتذار بسبب: اليوم ده');
reset role;
select t.eq((select decline_reason from offers where id=:'o1'), 'day', 'السبب اتسجل');
select t.eq((select count(*)::int from availability where nurse_id=:'nm' and day=:'d'), 0, 'اليوم اتشال من الإتاحة');
-- a decline without a reason still works (an app page opened before the update)
select t.login(:'admin');
insert into availability (nurse_id, day, quick, quick_slots) values (:'ns', :'d', true, '{morning,evening,night}')
  on conflict (nurse_id, day) do update set quick = true, quick_slots = excluded.quick_slots;
select send_offer(:'rid', :'ns') as o2 \gset
select t.login(:'sara');
select t.lives(format('select respond_offer(p_offer => %L, p_available => false)', :'o2'), 'اعتذار من غير سبب');
reset role;
select t.eq((select count(*)::int from availability where nurse_id=:'ns' and day=:'d'), 1, 'من غير سبب: الإتاحة زي ما هي');
-- history: an old visit by Sara, a coming one for Mona
insert into visits (request_id, nurse_id, starts_at, ends_at, status, nurse_amount) values (:'rid', :'ns', now() - interval '3 hours', now() - interval '2 hours', 'completed', 100) returning id as old \gset
insert into visits (request_id, nurse_id, starts_at, ends_at, status) values (:'rid', :'nm', now() + interval '50 hours', now() + interval '51 hours', 'confirmed') returning id as nxt \gset
insert into shift_reports (visit_id, nurse_id, vitals, notes) values (:'old', :'ns', '{"bp":"130/80"}', 'الجرح أحسن');
insert into handovers (visit_id, nurse_id, condition, next_nurse_todo) values (:'old', :'ns', 'stable', 'غيار بعد يومين');
select t.login(:'mona');
select t.eq((select next_todo from my_patient_history(:'nxt')), 'غيار بعد يومين', 'الممرضة الجديدة شايفة المطلوب منها');
select t.eq((select vitals->>'bp' from my_patient_history(:'nxt')), '130/80', 'وشايفة آخر قياسات');
select t.login(:'sara');
select t.eq((select count(*)::int from my_patient_history(:'nxt')), 0, 'غير صاحبة الزيارة ماتشوفش حاجة');
select t.eq((select count(*)::int from my_patient_history(:'old')), 0, 'والزيارة اللي خلصت مابتفتحش السجل');
-- earnings add up to the summary
select t.eq((select sum(amount) from my_earnings()), (select cycle_earnings from my_summary()), 'مجموع الزيارات = المستحق');
select t.eq((select count(*)::int from my_earnings()), (select cycle_visits from my_summary()), 'وعدد الزيارات مظبوط');
select t.ok(not has_function_privilege('anon', 'my_earnings()', 'execute') and not has_function_privilege('anon', 'my_patient_history(uuid)', 'execute')
  and not has_function_privilege('anon', 'respond_offer(uuid, boolean, text)', 'execute'), 'الزائر مالوش وصول');
