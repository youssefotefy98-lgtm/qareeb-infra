-- The family chooses a provider: who is shown, what is shown, the choice, "free now", the weekly confirmation, the certificate.
\set admin '00000000-0000-0000-0000-00000000000d'
\set mona '00000000-0000-0000-0000-0000000000b1'
\set karim '00000000-0000-0000-0000-0000000000b2'
\set sara '00000000-0000-0000-0000-0000000000b4'
select id as z from zones where name_ar='القاهرة' \gset
select id as nm from nurses where profile_id = :'mona' \gset
select id as nk from nurses where profile_id = :'karim' \gset
select id as ns from nurses where profile_id = :'sara' \gset
update visits set status = 'cancelled' where status not in ('completed', 'cancelled');
update offers set status = 'withdrawn' where status in ('sent', 'accepted');
update nurses set status = 'approved', docs_status = 'approved', license_expires_on = current_date + 400, contract_accepted_at = coalesce(contract_accepted_at, now()) where id in (:'nm', :'nk', :'ns');
update nurses set status = 'onboarding' where id not in (:'nm', :'nk', :'ns') and status = 'approved';
update nurses set full_name = 'منى السيد' where id = :'nm';
delete from nurse_documents where kind = 'experience';
delete from availability; delete from nurse_presence; delete from public_form_hits;
insert into availability (nurse_id, day, quick, quick_slots, shift_12, shift_24)
  select n, d::date, true, '{morning,evening,night}', true, true from unnest(array[:'nm', :'nk', :'ns']::uuid[]) n, generate_series(current_date, current_date + 20, interval '1 day') d;
select date_trunc('hour', now()) + interval '50 hours' as at1 \gset
create function pg_temp.shown(p_at timestamptz, p_service int default 3) returns text[] language sql as $$
  select coalesce(array_agg(x->>'id' order by x->>'id'), '{}') from jsonb_array_elements(public_providers(p_service::smallint, (select id from zones where name_ar='القاهرة'), p_at)) x $$;

-- who is shown
select t.anon();
select t.eq(cardinality(pg_temp.shown(:'at1')), 0, 'جدول محدش أكّده مايظهرش للعميل');
select t.login(:'mona'); select confirm_my_availability();
select t.login(:'sara'); select confirm_my_availability();
select t.login(:'karim'); select confirm_my_availability();
select t.anon();
select t.eq(pg_temp.shown(:'at1'), (select array_agg(x order by x) from unnest(array[:'nm', :'ns']) x), 'غيار الجروح: الأخصائيات المتاحات بس، والفني لأ');
select t.eq(cardinality(pg_temp.shown(:'at1', 1)), 3, 'الحقن: التلاتة');
update nurse_presence set confirmed_at = now() - interval '8 days' where nurse_id = :'ns';
select t.eq(pg_temp.shown(:'at1'), array[:'nm'], 'اللي ماأكدتش من أسبوع اختفت');
update nurse_presence set confirmed_at = now() where nurse_id = :'ns';
insert into requests (customer_id, patient_id, service_id, source, scheduled_at) select customer_id, patient_id, 3, 'phone', :'at1' from requests order by code limit 1 returning id as busy \gset
insert into visits (request_id, nurse_id, starts_at, ends_at, status) values (:'busy', :'ns', :'at1', :'at1'::timestamptz + interval '1 hour', 'confirmed') returning id as bv \gset
select t.eq(pg_temp.shown(:'at1'), array[:'nm'], 'اللي عندها زيارة في نفس الميعاد ماتظهرش');
update visits set status = 'cancelled' where id = :'bv'; update requests set status = 'cancelled' where id = :'busy';
select t.eq(cardinality(pg_temp.shown(now() + interval '90 days')), 0, 'ميعاد بعيد: مفيش حد');

-- what is shown
select public_providers(3::smallint, :z::smallint, :'at1', null, 'الدقي', 30.05, 31.24) as list \gset
select t.ok(:'list' !~ '01100000001|السيد|home_|phone|points|30\.0', 'لا موبايل ولا اسم كامل ولا مكان بيت');
select t.ok(:'list' like '%منى ا.%', 'الاسم الأول وأول حرف');
select t.ok(not has_function_privilege('anon', 'provider_card(uuid)', 'execute') and not has_function_privilege('anon', 'open_providers(smallint,smallint,timestamptz,int,int,text,double precision,double precision)', 'execute'), 'الزائر مايقدرش يسأل عن ممرض بعينه');
select t.ok(not has_table_privilege('authenticated', 'nurse_presence', 'insert') and not has_table_privilege('authenticated', 'availability_weekly', 'update'), 'الجداول الجديدة بتتكتب من الدوال بس');

-- booking with a choice
select public_book('أم علي','01077770001','الحاج علي',70::smallint,'male','شارع فيصل، عمارة 2',:z::smallint,3::smallint,:'at1',false,null,null,null,null,null,true,'الدقي',30.05,31.24,p_provider => :'ns') as b \gset
select id as rid, track_token as tok from requests where track_token = (:'b'::jsonb->>'token')::uuid \gset
select t.eq((select array_agg(nurse_id::text) from offers where request_id = :'rid'), array[:'ns'], 'الطلب راح للي اختارها العميل بس');
select t.eq(public_track(:'tok')->'provider'->>'state', 'asked', 'العميل شايف إننا بنسألها');
select t.eq((select body->>'chosen' from net.sent where body->>'track_token' = :'tok' limit 1), 'سارة', 'الإدارة عارفة العميل اختار مين');
select t.login(:'sara');
select t.eq((select my_presence()->'chosen_offers'->>0), (select id::text from offers where request_id = :'rid'), 'الممرضة شايفة إن العميل اختارها');
select t.lives(format('select respond_offer(%L, false, ''other'')', (select id from offers where request_id = :'rid')), 'اعتذرت');
select t.anon();
select t.eq((select count(*)::int from visit_events where request_id = :'rid' and type::text = 'choice_declined' and note = 'others'), 1, 'العميل بيوصله إنها اعتذرت');
select t.eq((select array_agg(nurse_id::text) from offers where request_id = :'rid' and status = 'sent'), array[:'nm'], 'وفي نفس الوقت بنسأل اللي بعدها');
select t.ok(not (public_provider_options(:'tok')::text like '%' || :'ns' || '%'), 'اللي اعتذرت مابتظهرش تاني في نفس الطلب');
select t.throws(format('select public_choose_provider(%L, %L)', :'tok', :'ns'), 'مابقاش متاح', 'ومايقدرش يختارها');
select t.lives(format('select public_choose_provider(%L, %L)', :'tok', :'nm'), 'يختار حد تاني من صفحة المتابعة');
select t.eq((select count(*)::int from offers where request_id = :'rid' and status = 'sent'), 1, 'عرض واحد مفتوح');
select t.lives(format('select public_choose_provider(%L, %L)', :'tok', :'nm'), 'ضغطتين ورا بعض مش مشكلة');
select t.eq((select count(*)::int from offers where request_id = :'rid'), 3, 'ومفيش عرض زيادة');
select t.login(:'mona');
select t.lives(format('select respond_offer(%L, true)', (select id from offers where request_id = :'rid' and status = 'sent')), 'وافقت');
select t.anon();
select t.eq(public_track(:'tok')->'provider'->>'state', 'accepted', 'العميل شايف مين وافق قبل التأكيد');
select t.eq((public_track(:'tok')->>'can_choose')::boolean, false, 'ومابقاش فيه اختيار');
select t.throws(format('select public_choose_provider(%L, %L)', :'tok', :'nk'), 'اتحدد خلاص', 'حتى من بره الصفحة');
select t.eq(pg_temp.shown(:'at1'), array[:'ns'], 'اللي وافقت لعيلة تانية مابتظهرش في نفس الميعاد');
-- she backs out after saying yes
select t.login(:'mona');
select t.lives(format('select respond_offer(%L, false, ''other'')', (select id from offers where request_id = :'rid' and status = 'accepted')), 'رجعت في كلامها');
select t.eq((select count(*)::int from visit_events where request_id = :'rid' and type::text = 'choice_declined'), 2, 'العميل بيعرف');
select t.eq(public_track(:'tok')->'provider'->>'state', 'declined', 'والصفحة بتقوله يختار تاني');
update requests set status = 'cancelled' where id = :'rid';

-- this person only
select t.anon();
select public_book('أم علي','01077770002','الحاج سمير',70::smallint,'male','شارع فيصل، عمارة 2',:z::smallint,3::smallint,:'at1',false,null,null,null,null,null,true,'الدقي',30.05,31.24,p_provider => :'ns', p_provider_only => true) as b \gset
select id as r2, track_token as tok2 from requests where track_token = (:'b'::jsonb->>'token')::uuid \gset
update offers set expires_at = now() - interval '1 minute' where request_id = :'r2';
select run_offer_timers();
select t.eq((select status::text from requests where id = :'r2') || (select count(*) from offers where request_id = :'r2'), 'new1', 'عايزها هي بس: ماسألناش حد غيرها');
select t.eq((select note from visit_events where request_id = :'r2' and type::text = 'choice_declined'), 'only', 'والعميل بيختار تاني');
update requests set status = 'cancelled' where id = :'r2';
select t.throws(format('select public_book(''أم علي'',''01077770003'',''سمير'',70::smallint,''male'',''شارع فيصل'',%s::smallint,3::smallint,%L,false,null,null,null,null,null,true,p_provider => %L)', :z, :'at1', :'nk'), 'مابقاش متاح', 'ماينفعش يختار حد مش مناسب للخدمة');
select t.eq((select count(*)::int from customers where phone = '01077770003'), 0, 'ولا حاجة اتسجلت');
select t.lives(format('select public_book(''أم علي'',''01077770004'',''سمير'',70::smallint,''male'',''شارع فيصل'',%s::smallint,3::smallint,%L,false,null,null,null,null,null,true)', :z, :'at1'), 'الحجز من غير اختيار شغال زي الأول');
select t.ok((select count(*) from offers o join requests r on r.id = o.request_id join customers c on c.id = r.customer_id where c.phone = '01077770004') >= 2, 'وبيروح لأقرب كذا واحد');
update offers set status = 'withdrawn' where status = 'sent';

-- free now
delete from availability where nurse_id = :'nm';
select t.anon();
select t.eq(pg_temp.shown(now() + interval '1 hour') @> array[:'nm'], false, 'مش مسجلة النهارده: مش ظاهرة');
select t.login(:'mona');
select t.ok(set_my_online(48) <= now() + interval '12 hours', 'متاح دلوقتي بحد أقصى 12 ساعة');
select t.anon();
select t.eq(pg_temp.shown(now() + interval '1 hour') @> array[:'nm'], true, 'شغّلت متاح دلوقتي: ظهرت للطلب السريع');
select t.eq(pg_temp.shown(:'at1') @> array[:'nm'], false, 'وماظهرتش لميعاد بعد يومين');
select t.eq((public_providers(3::smallint, :z::smallint, now() + interval '1 hour')->0->>'id'), :'nm', 'وهي أول واحدة في القايمة');
select public_book('أم علي','01077770005','نبيل',70::smallint,'male','شارع فيصل، عمارة 2',:z::smallint,3::smallint,now() + interval '1 hour',true,null,null,null,null,null,true,p_provider => :'nm') as b \gset
update offers set expires_at = now() - interval '1 minute' where nurse_id = :'nm' and status = 'sent';
select run_offer_timers();
select t.ok((select online_until is null from nurse_presence where nurse_id = :'nm'), 'سابت الطلب من غير رد: اتقفلت');
select t.eq((select count(*)::int from net.sent where body->>'event' = 'online_off'), 1, 'ووصلها ليه');
select t.login(:'mona'); select set_my_online(1);
update nurse_presence set online_until = now() + interval '5 minutes' where nurse_id = :'nm';
select warn_online_ending(); select warn_online_ending();
select t.eq((select count(*)::int from net.sent where body->>'event' = 'online_ending'), 1, 'تنبيه واحد قبل ما الوقت يخلص');
select t.lives('select set_my_online(0)', 'تقفلها بنفسها');
select t.anon();
select t.throws('select set_my_online(2)', 'مش حساب ممرض', 'للممرضين بس');

-- weekly schedule that repeats by itself
select t.login(:'mona');
select t.ok(save_my_weekly('{0,2}', '{morning}', false, false) >= 8, 'جدول ثابت سبت واتنين');
select t.ok((select bool_and(extract(dow from day) in (6, 1)) from availability where nurse_id = :'nm'), 'الأيام مظبوطة');
delete from availability where nurse_id = :'nm' and day = (select max(day) from availability where nurse_id = :'nm');
select count(*) as before from availability where nurse_id = :'nm' \gset
select roll_weekly();
select t.eq((select count(*)::int from availability where nurse_id = :'nm'), :before, 'يوم شالته بإيدها مابيرجعش');
update availability_weekly set filled_until = filled_until - 14 where nurse_id = :'nm';
delete from availability where nurse_id = :'nm' and day > availability_horizon() - 14;
select t.eq(roll_weekly(), 4, 'الأسابيع الجديدة بتتملي لوحدها');
select t.lives('select save_my_weekly(''{0,2}'', ''{}'', false, false)', 'وقف التكرار');
select t.eq((select count(*)::int from availability_weekly where nurse_id = :'nm'), 0, 'اتوقف');

-- reminders (sent by the clock, nobody is signed in)
select t.anon();
delete from availability where nurse_id = :'nm';
update nurse_presence set confirmed_at = now(), reminded_kind = null, reminded_at = null;
update nurse_presence set confirmed_at = now() - interval '5 days 1 hour' where nurse_id = :'nk';
update nurse_presence set confirmed_at = now() - interval '7 days 1 hour' where nurse_id = :'ns';
select t.eq(remind_availability(), 3, 'تلات تذكيرات');
select t.eq((select string_agg(reminded_kind, ',' order by reminded_kind) from nurse_presence where nurse_id in (:'nm', :'nk', :'ns')), 'confirm,empty,lapsed', 'كل واحد على حسب حالته');
select t.eq(remind_availability(), 0, 'ومش بيتكرروا كل يوم');
select t.login(:'sara'); select confirm_my_availability();
select t.eq((my_presence()->>'fresh')::boolean, true, 'ضغطة واحدة ترجّعها');
update nurse_presence set confirmed_at = now() - interval '40 days', reminded_kind = null where nurse_id = :'ns';
select t.eq(remind_availability(), 0, 'بعد شهر مفيش رسايل، دي محتاجة مكالمة');
update nurse_presence set confirmed_at = now() where nurse_id = :'ns';

-- experience certificate
select t.login(:'sara');
select t.eq(my_presence()->>'experience', 'missing', 'لسه ماترفعتش');
select t.lives('select set_my_experience(9)', 'كتبت سنين خبرتها');
insert into nurse_documents (nurse_id, kind, file_path) values (:'ns', 'experience', :'sara' || '/exp.jpg');
select t.anon();
select t.ok((select x->>'years' is null from jsonb_array_elements(public_providers(3::smallint, :z::smallint, :'at1')) x where x->>'id' = :'ns'), 'قبل المراجعة العميل مايشوفش السنين');
select t.login(:'admin');
select t.eq((select count(*)::int from jsonb_array_elements(admin_queue()->'items') i where i->>'kind' = 'experience'), 1, 'الإدارة عندها شهادة تراجعها');
select t.throws(format('select review_experience(%L, false)', :'ns'), 'اكتب السبب', 'الرفض بسبب');
select t.lives(format('select review_experience(%L, true, 7)', :'ns'), 'الإدارة وافقت على 7 سنين');
select t.anon();
select t.eq((select x->>'years' from jsonb_array_elements(public_providers(3::smallint, :z::smallint, :'at1')) x where x->>'id' = :'ns'), '7', 'العميل شايف 7 سنين');
select t.login(:'sara');
select t.throws('select set_my_experience(20)', 'اتراجعت خلاص', 'وماتقدرش تغيّرها بعد المراجعة');
select t.eq((my_presence()->'steps'->>'experience')::boolean, true, 'واتحسبت في إكمال البروفايل');
select t.throws(format('select review_experience(%L, true, 30)', :'ns'), 'Only management', 'الممرض مايراجعش لنفسه');
