-- The papers that prove a nurse is licensed: collected, prepared by management, and opened by the family of the request only.
\set admin '00000000-0000-0000-0000-00000000000d'
\set mona '00000000-0000-0000-0000-0000000000b1'
\set karim '00000000-0000-0000-0000-0000000000b2'
select id as z from zones where name_ar='القاهرة' \gset
select id as nm from nurses where profile_id = :'mona' \gset
update nurses set status = 'approved', docs_status = 'approved', license_expires_on = current_date + 400 where id = :'nm';
update visits set status = 'cancelled' where status not in ('completed', 'cancelled');
update offers set status = 'withdrawn' where status in ('sent', 'accepted');
delete from nurse_documents where nurse_id = :'nm'; delete from availability; delete from public_form_hits;
insert into availability (nurse_id, day, quick, quick_slots) select :'nm', d::date, true, '{morning,evening,night}' from generate_series(current_date, current_date + 5, interval '1 day') d;
insert into nurse_presence (nurse_id, confirmed_at) values (:'nm', now()) on conflict (nurse_id) do update set confirmed_at = now();
insert into nurse_documents (nurse_id, kind, file_path, verified) select :'nm', k, 'orig/' || k, k <> 'qualification' from unnest(array['license', 'syndicate_card', 'qualification', 'national_id', 'criminal_record']) k;
select id as dl from nurse_documents where nurse_id = :'nm' and kind = 'license' \gset
select id as dq from nurse_documents where nurse_id = :'nm' and kind = 'qualification' \gset
select id as di from nurse_documents where nurse_id = :'nm' and kind = 'national_id' \gset
select date_trunc('hour', now()) + interval '50 hours' as at1 \gset
create function pg_temp.queued() returns int language sql as $$ select count(*)::int from jsonb_array_elements(admin_queue()->'items') i where i->>'kind' = 'papers' and i->>'ref' = (select id::text from nurses where profile_id = '00000000-0000-0000-0000-0000000000b1') $$;

-- while choosing: which papers were checked, nothing to open
select t.anon();
select public_providers(3::smallint, :z::smallint, :'at1') as list \gset
select t.eq((select x->'papers' from jsonb_array_elements(:'list'::jsonb) x where x->>'id' = :'nm'), '["license", "syndicate_card"]'::jsonb, 'وهو بيختار: الورق المتراجع بس، والمؤهل لسه');
select t.ok(:'list' !~ 'orig/|national_id|criminal' and strpos(:'list', :'dl') = 0, 'مفيش ملفات ولا بطاقة ولا فيش');

-- management
select t.login(:'admin');
select t.eq(pg_temp.queued(), 1, 'الإدارة عندها ورق تجهّزه');
select t.throws(format('select review_paper(%L, ''show'', %L)', :'di', :'di' || '/a.jpg'), 'مش بتظهر', 'البطاقة ماتتعرضش أبداً');
select t.throws(format('select review_paper(%L, ''show'', %L)', :'dl', 'orig/license'), 'مسار', 'الصورة الأصلية ماتتعرضش');
select t.throws(format('select review_paper(%L, ''reject'')', :'dq'), 'السبب', 'الرفض بسبب');
select t.lives(format('select review_paper(%L, ''show'', %L)', :'dl', :'dl' || '/a.jpg'), 'نسخة الترخيص جهزت');
select t.eq(review_paper(:'dl', 'show', :'dl' || '/b.jpg'), :'dl' || '/a.jpg', 'النسخة القديمة بترجع عشان تتمسح');
select review_paper(:'dq', 'reject', null, 'الصورة مش واضحة');
select t.ok((select not verified and fix_note is not null from nurse_documents where id = :'dq'), 'المؤهل اترفض بملاحظة');
select t.lives(format('select review_paper(%L, ''show'', %L)', :'dq', :'dq' || '/a.jpg'), 'وبعدين اتجهز');
select t.ok((select verified and fix_note is null from nurse_documents where id = :'dq'), 'والورقة الجديدة بتتراجع بالتجهيز');
select review_paper((select id from nurse_documents where nurse_id = :'nm' and kind = 'syndicate_card'), 'hide');
select t.eq(pg_temp.queued(), 0, 'مفيش حاجة مستنية');
select t.login(:'karim');
select t.throws(format('select review_paper(%L, ''hide'')', :'dl'), 'Only management', 'الممرض مايجهزش ورق');

-- the family
select t.anon();
select public_book('أم علي','01077790001','الحاج علي',70::smallint,'male','شارع فيصل، عمارة 2',:z::smallint,3::smallint,:'at1',false,null,null,null,null,null,true,'الدقي',30.05,31.24,p_provider => :'nm') as b \gset
select id as rid, track_token as tok from requests where track_token = (:'b'::jsonb->>'token')::uuid \gset
select t.eq(public_track(:'tok')->'papers', '[]'::jsonb, 'قبل ما توافق على الطلب: مفيش ورق يتفتح');
select t.ok(paper_file(:'tok', :'dl') is null, 'ولا من السيرفر');
select t.login(:'mona'); select respond_offer((select id from offers where request_id = :'rid' and status = 'sent'), true); select t.anon();
select t.eq((select jsonb_agg(x->>'kind') from jsonb_array_elements(public_track(:'tok')->'papers') x), '["license", "qualification"]'::jsonb, 'وافقت: الترخيص والمؤهل بيتفتحوا');
select t.ok(public_track(:'tok')::text !~ 'orig/|b\.jpg', 'من غير مسار الملف');
select t.eq(paper_file(:'tok', :'dl'), :'dl' || '/b.jpg', 'السيرفر بيجيب النسخة المتغطية');
select t.ok(paper_file(:'tok', :'di') is null and paper_file(gen_random_uuid(), :'dl') is null, 'لا بطاقة ولا لينك تاني');
select t.ok(not has_function_privilege('anon', 'paper_file(uuid,uuid)', 'execute') and not has_function_privilege('authenticated', 'papers_to_open(uuid)', 'execute'), 'الملفات من السيرفر بس');
update requests set status = 'completed' where id = :'rid';
select t.ok(paper_file(:'tok', :'dl') is null, 'بعد ما الخدمة تخلص بيتقفل');
update requests set status = 'cancelled' where id = :'rid';
select t.ok(paper_file(:'tok', :'dl') is null, 'والملغي كمان');
