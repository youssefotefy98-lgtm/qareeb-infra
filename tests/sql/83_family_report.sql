-- The visit report reaches the family (without photos or the note for management), and an urgent patient alerts management until followed up.
\set admin '00000000-0000-0000-0000-00000000000d'
\set mona '00000000-0000-0000-0000-0000000000b1'
\set sara '00000000-0000-0000-0000-0000000000b4'
update visits set status = 'cancelled' where status not in ('completed', 'cancelled');
select id as nm from nurses where profile_id = :'mona' \gset
select id as ns from nurses where profile_id = :'sara' \gset
select t.anon();
select public_book('أم حسن','01088889999','الحاج حسن',72::smallint,'male','شارع الهرم، عمارة 4',(select id from zones where name_ar='القاهرة'),3::smallint,date_trunc('hour', now())+interval '40 hours',false,null,null,null,null,null,true,'الدقي',30.05,31.24,null,null) as b \gset
select (:'b'::jsonb->>'token') as tok \gset
select id as rid from requests where track_token = :'tok' \gset
delete from offers where request_id = :'rid';
update requests set status = 'confirmed', price_confirmed_at = now(), sessions = 3 where id = :'rid';
insert into visits (request_id, nurse_id, starts_at, ends_at, status, session_no) values (:'rid', :'nm', now() - interval '1 hour', now(), 'started', 1) returning id as v1 \gset
insert into visits (request_id, nurse_id, starts_at, ends_at, status, session_no) values (:'rid', :'nm', now() - interval '30 minutes', now(), 'started', 2) returning id as v2 \gset
insert into visits (request_id, nurse_id, starts_at, ends_at, status, session_no) values (:'rid', :'ns', now() + interval '1 day', now() + interval '25 hours', 'confirmed', 3) returning id as v3 \gset
create function pg_temp.items() returns jsonb language sql as $$ select coalesce(jsonb_agg(i), '[]') from jsonb_array_elements(admin_queue()->'items') i where i->>'kind' = 'patient_urgent' $$;
grant execute on function pg_temp.items() to public;
create function pg_temp.last_payload(p_event text) returns jsonb language sql as $$ select body::jsonb from net.sent where body::jsonb->>'event' = p_event order by id desc limit 1 $$;

-- a stable visit
set role authenticated;
select t.login(:'sara');
select t.throws(format('select submit_visit_report(%L, p_condition => ''stable'')', :'v1'), 'مش بتاعتك', 'ممرض تاني مايكتبش التقرير');
select t.login(:'mona');
select t.lives(format($$select submit_visit_report(p_visit => %L, p_vitals => '{"bp":"120/80"}', p_notes => 'مسودة قديمة', p_photos => '{}', p_medications => '[]', p_condition => 'stable')$$, :'v1'), 'التقرير يتحفظ');
select t.lives(format($$select submit_visit_report(p_visit => %L, p_vitals => '{"bp":"130/80","pulse":78}', p_medications => '[{"name":"محلول ملح"}]', p_notes => 'الجرح نضيف',
  p_photos => array['00000000-0000-0000-0000-0000000000b1/wound.jpg'], p_condition => 'stable', p_private_note => 'الأسرة بتدي دوا من غير روشتة')$$, :'v1'), 'ولو اتبعت تاني يتحفظ');
reset role; select t.anon();
select t.eq(jsonb_array_length(public_track(:'tok')->'reports'), 0, 'التقرير مايظهرش للأسرة قبل ما الزيارة تتقفل');
select t.login(:'mona'); select complete_visit(:'v1'); 
set role anon; select t.anon();
select public_track(:'tok')->'reports' as reps \gset
select t.eq(jsonb_array_length(:'reps'::jsonb), 1, 'الأسرة شايفة تقرير واحد للزيارة، مش النسختين');
select t.eq(:'reps'::jsonb->0->>'notes', 'الجرح نضيف', 'وهو آخر نسخة');
select t.eq(:'reps'::jsonb->0->'vitals'->>'bp', '130/80', 'بالقياسات');
select t.eq(:'reps'::jsonb->0->'medications'->>0, 'محلول ملح', 'والعلاج');
select t.eq(:'reps'::jsonb->0->>'condition', 'stable', 'وحالة المريض');
select t.ok(:'reps' !~ 'روشتة|wound|photo|private', 'ملاحظة الإدارة والصور مش عند الأسرة');
select t.ok(not has_function_privilege('anon', 'family_reports(uuid)', 'execute') and not has_function_privilege('authenticated', 'family_reports(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'flag_patient_urgent(uuid, text)', 'execute') and not has_function_privilege('anon', 'close_patient_urgent(uuid)', 'execute')
  and not has_function_privilege('anon', 'submit_visit_report(uuid, jsonb, jsonb, text, text[], patient_condition, text)', 'execute'), 'الدوال الداخلية مقفولة');
reset role;
select t.eq(pg_temp.last_payload('completed')->'request'->>'family_report', 'true', 'رسالة نهاية الزيارة عارفة إن فيه تقرير');
select t.eq((select count(*)::int from visit_events where visit_id = :'v1' and type = 'patient_urgent'), 0, 'حالة مستقرة: مفيش تنبيه');

-- an urgent one
select t.login(:'mona'); set role authenticated;
select submit_visit_report(p_visit => :'v2', p_vitals => '{"spo2":85}', p_notes => 'المريض تعبان ومحتاج دكتور', p_condition => 'urgent');
select submit_visit_report(p_visit => :'v2', p_vitals => '{"spo2":85}', p_notes => 'المريض تعبان ومحتاج دكتور', p_condition => 'urgent');
select submit_handover(:'v2', 'urgent', 'قياس الأكسجين');
select complete_visit(:'v2');
select t.throws(format('select close_patient_urgent(%L)', :'v2'), 'Only management', 'الممرض مايقفلش التنبيه');
reset role;
select t.eq((select count(*)::int from visit_events where visit_id = :'v2' and type = 'patient_urgent'), 1, 'الحالة العاجلة: تنبيه واحد حتى لو التقرير اتبعت مرتين');
select t.eq(pg_temp.last_payload('patient_urgent')->>'note', 'المريض تعبان ومحتاج دكتور', 'التنبيه فيه كلام الممرض');
select t.login(:'admin'); set role authenticated;
select t.eq(jsonb_array_length(pg_temp.items()), 1, 'ظاهرة في محتاج منك دلوقتي بعد ما الزيارة خلصت');
select t.eq(admin_queue()->'items'->0->>'kind', 'patient_urgent', 'وأول حاجة في القايمة');
select t.eq(pg_temp.items()->0->>'phone', '01088889999', 'ومعاها رقم الأسرة');
select t.eq((select private_note from shift_reports where visit_id = :'v1' and private_note is not null), 'الأسرة بتدي دوا من غير روشتة', 'الإدارة شايفة الملاحظة الخاصة');
reset role; update requests set status = 'cancelled' where id = :'rid'; set role authenticated;
select t.eq(jsonb_array_length(pg_temp.items()), 1, 'ولو الأسرة لغت الباقي، التنبيه يفضل');
reset role; update requests set status = 'in_progress' where id = :'rid'; update visits set status = 'confirmed' where id = :'v3'; set role authenticated;
select t.lives(format('select close_patient_urgent(%L)', :'v2'), 'الإدارة تسجل المتابعة');
select t.lives(format('select close_patient_urgent(%L)', :'v2'), 'والدوسة التانية مابتعملش حاجة');
select t.eq(jsonb_array_length(pg_temp.items()), 0, 'واتشالت من القايمة');
reset role;
select t.eq((select count(*)::int from visit_events where visit_id = :'v2' and type = 'patient_urgent_closed' and actor_id = :'admin'), 1, 'ومتسجل مين تابعها');
select t.eq((select urgent_closed_by from visits where id = :'v2'), :'admin'::uuid, 'على الزيارة نفسها كمان');
select t.anon();
select t.eq((select string_agg(x->>'session_no', ',') from jsonb_array_elements(public_track(:'tok')->'reports') x), '2,1', 'الباقة: التقارير الأحدث الأول');
-- the next nurse
select t.login(:'sara'); set role authenticated;
select t.eq((select string_agg(condition, ',') from my_patient_history(:'v3')), 'urgent,stable', 'الممرض الجاي شايف الحالة بعد كل زيارة');
select t.ok((select string_agg(to_jsonb(h)::text, '') from my_patient_history(:'v3') h) !~ 'روشتة', 'وملاحظة الإدارة مش عنده');
reset role;

-- a report from a page opened before the update: management only, and the family is not told to look for it
update visits set status = 'started', starts_at = now() - interval '5 minutes' where id = :'v3';
select t.login(:'sara');
select t.lives(format($$select submit_visit_report(p_visit => %L, p_vitals => '{}', p_medications => '[]', p_notes => 'نسخة قديمة', p_photos => '{}')$$, :'v3'), 'الصفحة القديمة لسه بتحفظ');
select complete_visit(:'v3');
select t.anon();
select t.eq(jsonb_array_length(public_track(:'tok')->'reports'), 2, 'تقرير من غير حالة مايظهرش للأسرة');
select t.eq((select body::jsonb->'request'->>'family_report' from net.sent where body::jsonb->>'event' = 'completed' order by id desc limit 1), 'false', 'والرسالة ماتقولش إن فيه تقرير');
