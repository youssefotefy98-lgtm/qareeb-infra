-- Management control room: who may read it, and that each request shows the right next step.
\set admin '00000000-0000-0000-0000-00000000000d'
set role anon; select t.anon();
select t.throws('select admin_queue()', 'permission', 'زائر مايشوفش قايمة الإدارة');
select t.throws($$select admin_search('منى')$$, 'permission', 'زائر مايقدرش يبحث');
select t.throws('select admin_customers()', 'permission', 'زائر مايشوفش العملاء');
select t.throws('select admin_reports(current_date, current_date)', 'permission', 'زائر مايشوفش التقارير');
reset role; set role authenticated; select t.login('00000000-0000-0000-0000-0000000000b2');
select t.throws('select admin_queue()', 'management', 'الممرض مايشوفش قايمة الإدارة');
select t.throws($$select admin_search('01')$$, 'management', 'الممرض مايقدرش يبحث في العملاء');
select t.throws('select admin_customers()', 'management', 'الممرض مايشوفش العملاء');
select t.throws('select admin_reports(current_date, current_date)', 'management', 'الممرض مايشوفش التقارير');
reset role;
-- one request walked through its stages
select public_book('عميل اللوحة','01066665555','المريض صابر',70::smallint,'male','المعادي',(select id from zones where name_ar='القاهرة'),3::smallint,now()+interval '1 day',false,null,null,null,null,null,true,'المعادي',30.0,31.2,null,null) as b \gset
select id as rid, code as rcode from requests where track_token=(:'b'::jsonb->>'token')::uuid \gset
create function pg_temp.kinds(p uuid) returns text language sql as $$ select coalesce(string_agg(i->>'kind', ',' order by i->>'kind'), '') from jsonb_array_elements(admin_queue()->'items') i where i->>'request_id' = p::text $$;
select t.login(:'admin');
select t.eq(pg_temp.kinds(:'rid'), 'price', 'طلب جديد: محتاج سعر');
select t.lives(format('select set_request_price(%L, 400, null)', :'rid'), 'السعر اتحدد');
select t.ok(pg_temp.kinds(:'rid') !~ 'price', 'بعد السعر مابيطلبش سعر تاني');
update offers set sent_at = now() - interval '50 minutes' where request_id = :'rid';
select t.eq(pg_temp.kinds(:'rid'), 'no_reply', 'الممرضين ماردوش من نص ساعة: يظهر للإدارة');
select o.id as oid, n.profile_id as nurse from offers o join nurses n on n.id = o.nurse_id where o.request_id = :'rid' and o.status = 'sent' order by o.sent_at limit 1 \gset
select t.login(:'nurse');
select t.lives(format('select respond_offer(%L, true)', :'oid'), 'ممرض وافق');
select t.login(:'admin');
select t.eq(pg_temp.kinds(:'rid'), '', 'مستنيين العربون لسه بدري: مايزعجش الإدارة');
update requests set price_confirmed_at = now() - interval '3 hours' where id = :'rid';
select t.eq(pg_temp.kinds(:'rid'), 'deposit', 'العربون اتأخر ساعتين: فكّر العميل');
select t.lives(format('select submit_payment(%L, 100, %L, %L, null, %L)', :'b'::jsonb->>'token', 'instapay', 'عملية 5521', 'customer'), 'العميل بعت تحويل');
select t.eq(pg_temp.kinds(:'rid'), 'payment', 'التحويل يظهر بدل التذكير');
select t.lives(format('select review_payment(%L, true, null, null)', (select id from payments where request_id=:'rid' and status='pending')), 'التحويل اتأكد');
select t.eq(pg_temp.kinds(:'rid'), 'confirm', 'كله جاهز: أكّد الحركة');
select t.lives(format('select confirm_move(%L)', (select id from offers where request_id=:'rid' and status='accepted')), 'الحركة اتأكدت');
select t.eq(pg_temp.kinds(:'rid'), '', 'طلب مؤكد لبكرة: مفيش مطلوب');
update visits set starts_at = now() + interval '10 minutes', ends_at = now() + interval '70 minutes' where request_id = :'rid';
select t.eq(pg_temp.kinds(:'rid'), 'not_moving', 'فاضل 10 دقايق والممرض ماتحركش');
select t.eq((select (i->>'level')::int from jsonb_array_elements(admin_queue()->'items') i where i->>'request_id' = :'rid'), 3, 'ودي في أعلى القايمة');
insert into visit_events (visit_id, request_id, type) select id, request_id, 'emergency' from visits where request_id = :'rid';
select t.ok(pg_temp.kinds(:'rid') ~ 'emergency', 'الطوارئ تظهر');
-- each open request is counted in exactly one stage
select t.eq((select sum(value::int) from jsonb_each_text(admin_queue()->'stages')), (select count(*) from requests where status not in ('completed','cancelled')), 'كل طلب شغال في مرحلة واحدة');
-- search
select t.eq(admin_search(:'rcode')->'requests'->0->>'id', :'rid', 'بحث برقم الطلب');
select t.eq(admin_search('+20 106 666 5555')->'customers'->0->>'full_name', 'عميل اللوحة', 'بحث بالموبايل بكود الدولة');
select t.eq(admin_search('٦٦٦٦٥٥٥٥')->'customers'->0->>'full_name', 'عميل اللوحة', 'بحث بأرقام عربي');
select t.eq(jsonb_array_length(admin_search('%%')->'customers'), 0, 'علامة % مابترجعش كل العملاء');
-- customers and reports agree with the tables
select t.eq((admin_customers()->>'total')::bigint, (select count(*) from customers), 'صفحة العملاء فيها كل العملاء');
select t.eq((admin_customers('01066665555')->'rows'->0->>'paid')::numeric, (select paid_amount from requests where id=:'rid'), 'المدفوع مظبوط');
select t.eq((admin_reports(current_date - 400 + 1, current_date + 0)->'now'->>'requests')::bigint, (select count(*) from requests where (created_at at time zone 'Africa/Cairo')::date <= current_date), 'عدد الطلبات في التقرير مظبوط');
select t.throws('select admin_reports(current_date, current_date - 1)', 'الفترة', 'فترة بالعكس مرفوضة');
