-- Own times, night after midnight, nursing against assistant services, why somebody is hidden, the nearest free times.
\set admin '00000000-0000-0000-0000-00000000000d'
\set mona '00000000-0000-0000-0000-0000000000b1'
\set sara '00000000-0000-0000-0000-0000000000b4'
select id as z from zones where name_ar='القاهرة' \gset
select id as nm from nurses where profile_id = :'mona' \gset
select id as ns from nurses where profile_id = :'sara' \gset
update visits set status = 'cancelled' where status not in ('completed', 'cancelled');
update offers set status = 'withdrawn' where status in ('sent', 'accepted');
update nurses set status = 'onboarding' where id not in (:'nm', :'ns') and status = 'approved';
update nurses set status = 'approved', docs_status = 'approved', category = 'specialist', paused_hold = false, paused_until = null, license_expires_on = current_date + 400, contract_accepted_at = coalesce(contract_accepted_at, now()) where id = :'nm';
update nurses set status = 'approved', docs_status = 'approved', category = 'aide', paused_hold = false, paused_until = null, license_expires_on = null, contract_accepted_at = coalesce(contract_accepted_at, now()) where id = :'ns';
delete from availability; delete from availability_weekly; delete from nurse_presence; delete from public_form_hits;
select ((now() at time zone 'Africa/Cairo')::date + 3) as d \gset
create function pg_temp.at(p_day date, p_time text) returns timestamptz language sql as $$ select (p_day + p_time::time) at time zone 'Africa/Cairo' $$;
create function pg_temp.who(p_service int, p_at timestamptz) returns text[] language sql as $$
  select coalesce(array_agg(x->>'id' order by x->>'id'), '{}') from jsonb_array_elements(public_providers(p_service::smallint, (select id from zones where name_ar='القاهرة'), p_at)) x $$;

-- own times
select t.login(:'mona');
select t.eq(save_my_days(array[:'d']::date[], '{}', '{16:30-19:00}'), 1, 'سجلت وقت معين');
select t.anon();
select t.eq(pg_temp.who(1, pg_temp.at(:'d', '16:30')), array[:'nm'], 'أول الوقت: ظاهرة');
select t.eq(pg_temp.who(1, pg_temp.at(:'d', '18:00')), array[:'nm'], 'الزيارة بتخلص مع آخر الوقت: ظاهرة');
select t.eq(cardinality(pg_temp.who(1, pg_temp.at(:'d', '18:30'))), 0, 'الزيارة هتعدي الوقت: مش ظاهرة');
select t.eq(cardinality(pg_temp.who(1, pg_temp.at(:'d', '10:00'))), 0, 'وقت معين مش معناه طول اليوم');
select t.login(:'mona');
select t.throws(format('select save_my_days(array[%L]::date[], ''{}'', ''{25:00-26:00}'')', :'d'), 'راجع الوقت', 'وقت غلط');
select t.throws(format('select save_my_days(array[%L]::date[], ''{}'', ''{16:00-16:00}'')', :'d'), 'راجع الوقت', 'من ساعة لنفسها');
select t.throws('select save_my_days(array[current_date - 3], ''{morning}'')', 'من النهارده', 'يوم فات');
select t.throws('select save_my_days(array[current_date + 200], ''{morning}'')', 'من النهارده', 'يوم بعيد');
select save_my_days(array[:'d']::date[], '{}', '{22:00-02:00}');
select t.anon();
select t.eq(pg_temp.who(1, pg_temp.at(:'d'::date + 1, '00:30')), array[:'nm'], 'وقت بيعدي نص الليل');
select t.eq(cardinality(pg_temp.who(1, pg_temp.at(:'d'::date + 1, '01:30'))), 0, 'وبيقف عند آخره');

-- the night belongs to the day it started in
select t.login(:'mona'); select save_my_days(array[:'d']::date[], '{night}'); select t.anon();
select t.eq(pg_temp.who(1, pg_temp.at(:'d'::date + 1, '02:00')), array[:'nm'], 'الساعة 2 الفجر تبع ليلة اليوم اللي قبله');
select t.eq(cardinality(pg_temp.who(1, pg_temp.at(:'d', '02:00'))), 0, 'مش تبع اليوم نفسه');

-- day or night shift
select t.login(:'mona'); select save_my_days(array[:'d']::date[], '{}', '{}', true, false, 'day'); select t.anon();
select t.eq(pg_temp.who(8, pg_temp.at(:'d', '08:00')), array[:'nm'], 'شيفت نهاري');
select t.eq(cardinality(pg_temp.who(8, pg_temp.at(:'d', '20:00'))), 0, 'الليلي لأ');

-- nursing against assistant services
select t.login(:'mona'); select save_my_days(array[:'d']::date[], '{morning}', '{}', true, true);
select t.login(:'sara'); select save_my_days(array[:'d']::date[], '{morning}', '{}', true, true); select t.anon();
select t.eq(pg_temp.who(6, pg_temp.at(:'d', '09:00')), array[:'ns'], 'شيفت مساعد: المساعدة بس');
select t.eq(pg_temp.who(8, pg_temp.at(:'d', '09:00')), array[:'nm'], 'شيفت تمريض: الممرضة بس');
select t.eq(pg_temp.who(1, pg_temp.at(:'d', '09:00')), array[:'nm'], 'الحقن: الممرضة بس');
select t.login(:'sara');
select t.ok((select bool_and((x->>'id')::int in (6, 7, 10)) and count(*) = 3 from jsonb_array_elements(my_presence()->'services') x), 'المساعدة شايفة خدماتها بس');
select t.login(:'mona');
select t.ok((select bool_and((x->>'id')::int not in (6, 7, 10)) and count(*) > 3 from jsonb_array_elements(my_presence()->'services') x), 'والممرضة خدماتها');
select set_my_services('{1}'); select t.anon();
select t.eq(cardinality(pg_temp.who(1, pg_temp.at(:'d', '09:00'))), 0, 'قفلت الحقن: مابتظهرش فيها');
select t.eq(pg_temp.who(3, pg_temp.at(:'d', '09:00')), array[:'nm'], 'وظاهرة في الغيار');
select t.login(:'mona');
select t.throws('select set_my_services((select array_agg(id) from services))', 'خدمة واحدة', 'مايقفلش كله');
select set_my_services('{}');

-- the same rule sends the request by itself
select t.anon();
select public_book('أم علي','01077790001','الحاج علي',70::smallint,'male','شارع فيصل، عمارة 2',:z::smallint,6::smallint,pg_temp.at(:'d', '09:00'),false,null,null,null,null,null,true,'الدقي',30.05,31.24) as b \gset
select t.anon();
select t.eq((select array_agg(nurse_id::text) from offers o join requests r on r.id = o.request_id where r.track_token = (:'b'::jsonb->>'token')::uuid), array[:'ns'], 'طلب المساعد راح للمساعدة بس');
update offers set status = 'withdrawn' where status = 'sent';

-- why somebody is hidden
select t.login(:'mona');
select t.eq((my_presence()->'hidden')::text, '[]', 'ظاهرة: مفيش سبب');
select t.anon(); update nurses set license_expires_on = current_date - 1 where id = :'nm';
select t.login(:'mona'); select t.eq((my_presence()->'hidden')::text, '["license"]', 'الترخيص المنتهي بيتقال لها');
select t.throws('select * from providers_hidden()', 'Only management', 'كشف الأسباب للإدارة بس');
select t.login(:'admin'); select t.eq((select reasons from providers_hidden() where nurse_id = :'nm'), array['license'], 'وللإدارة');
select t.anon(); update nurses set license_expires_on = current_date + 400 where id = :'nm'; update nurse_presence set confirmed_at = now() - interval '8 days' where nurse_id = :'nm';
select t.login(:'mona'); select t.eq((my_presence()->'hidden')::text, '["stale"]', 'جدول محتاج تأكيد'); select confirm_my_availability();

-- the nearest times
select t.anon();
select public_next_times(3::smallint, :z::smallint, pg_temp.at(:'d', '20:00')) as times \gset
select t.ok(cardinality(:'times'::timestamptz[]) between 1 and 4 and pg_temp.at(:'d', '12:00') = any(:'times'::timestamptz[]), 'أقرب مواعيد فيها حد');
select t.ok((select bool_and(cardinality(pg_temp.who(3, x)) = 1) from unnest(:'times'::timestamptz[]) x), 'وكل ميعاد فيه حد فعلاً');
select t.ok(not has_function_privilege('anon', 'provider_hidden(uuid)', 'execute') and not has_function_privilege('anon', 'avail_fits(uuid,text,timestamptz,numeric)', 'execute'), 'الزائر مايسألش عن ممرض بعينه');

-- days are written through the functions only
select t.eq((select cmd from pg_policies where tablename = 'availability' and policyname = 'nurse_avail'), 'SELECT', 'مفيش كتابة مباشرة على جدول الإتاحة');
select t.login(:'mona');
-- a weekly schedule keeps the own times
select save_my_weekly('{0,1,2,3,4,5,6}', '{}', false, false, '{17:00-20:00}', 'any');
select t.ok((select bool_and(custom = '{17:00-20:00}' and quick) from availability where nurse_id = :'nm'), 'الجدول الثابت بيحفظ الوقت المعين');
