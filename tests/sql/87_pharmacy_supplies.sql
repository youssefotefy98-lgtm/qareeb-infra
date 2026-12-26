-- Supplies from a partner pharmacy: the nurse picks, the family approves, the pharmacy delivers, and who sees what on the way.
\set owner '00000000-0000-0000-0000-00000000000a'
\set admin '00000000-0000-0000-0000-00000000000d'
\set mona '00000000-0000-0000-0000-0000000000b1'
\set sara '00000000-0000-0000-0000-0000000000b4'
update visits set status = 'cancelled' where status not in ('completed', 'cancelled');
select id as nm from nurses where profile_id = :'mona' \gset
insert into partners (kind, name, code, phone, lat, lng, supplies_active, supply_discount, customer_discount, delivery_fee, delivery_minutes, districts) values
  ('pharmacy', 'النور', 'NOORX', '01211110001', 30.02, 31.47, true, 0.15, 0.10, 20, 45, '{التجمع الخامس}'),
  ('pharmacy', 'الشفا', 'SHIFAX', '01211110002', 30.03, 31.48, true, 0.12, 0.12, 0, 60, '{}'),
  ('pharmacy', 'بعيدة', 'FARX', '01211110003', 29.90, 30.90, true, 0.20, 0.10, 0, 60, '{}'),
  ('pharmacy', 'مقفولة', 'OFFX', '01211110004', 30.02, 31.47, false, 0.20, 0.10, 0, 60, '{التجمع الخامس}');
select id as ph1 from partners where code = 'NOORX' \gset
select id as ph2 from partners where code = 'SHIFAX' \gset
select id as gauze from supply_items where name_ar = 'شاش معقم' \gset
select id as glove from supply_items where name_ar = 'جوانتي كشف' \gset
select id as diaper from supply_items where name_ar = 'حفاضات كبار' \gset
insert into pharmacy_prices (pharmacy_id, item_id, price) select p.id, i.id, 25 from partners p, supply_items i where p.code in ('NOORX', 'SHIFAX', 'FARX', 'OFFX') and i.id in (:gauze, :glove);
update partners set supplies_active = false where code in ('NOORX', 'SHIFAX', 'FARX');      -- opened once the trial part is over
update pharmacy_prices set price = 105 where item_id = :glove and pharmacy_id in (select id from partners where code not like 'TRIAL-%');
update pharmacy_prices set price = 30 where item_id = :gauze and pharmacy_id = :'ph2';

create function pg_temp.book(p_phone text, p_patient text) returns uuid language plpgsql as $$
declare tk uuid; rid uuid; v uuid;
begin
  perform t.anon();
  tk := public_book('أم علي', p_phone, p_patient, 70::smallint, 'male', 'فيلا 12، شارع التسعين', (select id from zones where name_ar = 'القاهرة'), 3::smallint, now() + interval '30 hours', false, 'قرحة فراش', null, null, null, null, true, 'التجمع الخامس', 30.02, 31.47, null, null) ->> 'token';
  select id into rid from requests where track_token = tk;
  delete from offers where request_id = rid;
  update requests set status = 'in_progress', price_confirmed_at = now() where id = rid;
  insert into visits (request_id, nurse_id, starts_at, ends_at, status) values (rid, (select id from nurses where phone = '01100000001'), now(), now() + interval '1 hour', 'started') returning id into v;
  return v;
end $$;
create function pg_temp.last(p_event text) returns jsonb language sql as $$ select body from net.sent where url like '%supplies' and body ->> 'event' = p_event order by id desc limit 1 $$;
create function pg_temp.kinds() returns text language sql as $$ select string_agg(i ->> 'kind', ',') from jsonb_array_elements(admin_queue() -> 'items') i where i ->> 'kind' like 'supply%' $$;
grant execute on function pg_temp.kinds() to public;
grant usage on schema public to anon;
select pg_temp.book('01055550001', 'الحاج علي') as v1 \gset
select r.track_token as tok, r.id as rid from requests r join visits v on v.request_id = r.id where v.id = :'v1' \gset
\set list1 '[{"id":' :gauze ',"qty":4},{"id":' :glove ',"qty":1}]'

-- switch
select t.login(:'mona'); set role authenticated;
select t.eq((select count(*)::int from supply_list(:'v1')), 0, 'السيستم مقفول: القايمة مش ظاهرة للممرض');
select t.throws(format('select request_supplies(%L, %L)', :'v1', :'list1'), 'مش شغال', 'والطلب بيترفض');
select t.throws('select set_supplies_mode(''on'')', 'للمدير بس', 'الممرض مايشغلوش');
reset role; select t.login(:'admin');
select t.throws('select set_supplies_mode(''on'')', 'للمدير بس', 'ولا موظف الإدارة');
select t.login(:'owner'); select set_supplies_mode('trial');
select t.login(:'mona');
select t.eq((select count(*)::int from supply_list(:'v1')), 0, 'في التجربة: عميل حقيقي مايظهرلوش حاجة');
select pg_temp.book('+201000000001', 'تجربة يوسف') as vt \gset
select t.login(:'mona'); 
select t.ok((select count(*) from supply_list(:'vt')) >= 16, 'طلب برقم الإدارة بيظهر في التجربة');
update partners set phone = '01000000001' where code like 'TRIAL-%';      -- no accounts yet when the test database is built
select request_supplies(:'vt', :'list1') as ot \gset
select t.ok((select p.code like 'TRIAL-%' and o.status = 'waiting_family' and o.total > 0 from supply_orders o join partners p on p.id = o.pharmacy_id where o.id = :'ot'), 'التجربة شغالة بالصيدليات التجريبية من غير أي تجهيز');
delete from supply_orders where id = :'ot'; delete from net.sent where url like '%supplies';
select t.login(:'owner');
select t.throws('select set_supplies_mode(''on'')', 'الصيدليات التجريبية', 'مايشتغلش لعملاء حقيقيين والصيدليات التجريبية مفتوحة');
update partners set supplies_active = false where code like 'TRIAL-%';
select set_supplies_mode('on');
update partners set supplies_active = true where code in ('NOORX', 'SHIFAX', 'FARX');

-- the nurse
select t.login(:'sara'); set role authenticated;
select t.throws(format('select request_supplies(%L, %L)', :'v1', :'list1'), 'مش بتاعتك', 'ممرض تاني مايطلبش');
select t.login(:'mona');
select t.throws(format('select request_supplies(%L, ''[]'')', :'v1'), 'واحدة على الأقل', 'قايمة فاضية');
select t.throws(format('select request_supplies(%L, %L)', :'v1', '[{"id":' || :gauze || ',"qty":500}]'), 'مش مقبولة', 'كمية أكبر من المسموح');
select t.throws(format('select request_supplies(%L, %L)', :'v1', '[{"id":' || :gauze || ',"qty":10},{"id":' || :gauze || ',"qty":10}]'), 'مش مقبولة', 'نفس الصنف مرتين مايعدّيش الحد المسموح');
select t.throws(format('select request_supplies(%L, ''[{"id":999,"qty":1}]'')', :'v1'), 'مش مقبولة', 'صنف برّه القايمة');
select t.lives(format('select request_supplies(%L, %L)', :'v1', :'list1'), 'الممرض يطلب');
select t.lives(format('select request_supplies(%L, %L)', :'v1', :'list1'), 'ولو اتبعت تاني');
select t.eq((select count(*)::int from supply_orders), 0, 'الممرض مايقراش طلبات المستلزمات ولا أرقامها');
reset role;
select id as o1 from supply_orders where visit_id = :'v1' \gset
select t.eq((select count(*)::int from net.sent where body ->> 'event' = 'supplies_ready'), 1, 'الأهل وصلهم مرة واحدة');
select t.eq((select pharmacy_id from supply_orders where id = :'o1'), :'ph1'::uuid, 'الصيدلية اللي بتخدم المنطقة هي الأولى');
select t.eq((select array[list_total, discount, delivery_fee, total, qareeb_amount] from supply_orders where id = :'o1'), array[205, 20, 20, 205, 10]::numeric[], 'الحساب: 205 قبل الخصم، 20 للأهل، 20 توصيل، والباقي من نسبة الصيدلية لرفيق هوم كير');
select t.ok(pg_temp.last('supplies_ready') -> 'pharmacy' ->> 'token' is null, 'لينك الصيدلية مايتبعتش في رسالة الأهل');

-- the family
select pharmacy_token as pt from supply_orders where id = :'o1' \gset
set role anon; select t.anon();
select t.ok(public_pharmacy_order(:'pt') is null, 'الصيدلية ماتشوفش حاجة قبل موافقة الأهل');
select t.throws(format('select public_pharmacy_step(%L, ''accept'')', :'pt'), 'مابقاش شغال', 'ولا تقبل');
select t.eq(public_supplies(:'tok') -> 0 ->> 'status', 'waiting_family', 'الأهل شايفين الطلب مستني موافقتهم');
select t.ok(public_supplies(:'tok')::text !~ 'token|qareeb_amount', 'من غير لينك الصيدلية ولا حساب رفيق هوم كير معاها');
select t.eq(jsonb_array_length(public_supplies(gen_random_uuid())), 0, 'لينك غلط مايجيبش حاجة');
select t.throws(format('select public_supply_answer(%L, %L, true, 205)', gen_random_uuid(), :'o1'), 'مش موجود', 'لينك عيلة تانية مايوافقش');
select t.throws(format('select public_supply_answer(%L, %L, true, 150)', :'tok', :'o1'), 'السعر اتغيّر', 'الموافقة على سعر قديم بتترفض');
select t.throws(format('select public_supply_received(%L, %L, true)', :'tok', :'o1'), 'لسه ماوصلش', 'مايتأكدش استلام قبل التوصيل');
select t.lives(format('select public_supply_answer(%L, %L, true, 205)', :'tok', :'o1'), 'الأهل وافقوا');
select t.throws(format('select public_supply_answer(%L, %L, false)', :'tok', :'o1'), 'اترد عليه', 'والرد مرة واحدة');

-- the pharmacy
select t.eq(public_pharmacy_order(:'pt') ->> 'status', 'sent', 'الصيدلية شايفة الطلب بعد الموافقة');
select t.ok(public_pharmacy_order(:'pt') -> 'deliver_to' = 'null' and public_pharmacy_order(:'pt')::text !~ 'التسعين|01055550001|الحاج علي|قرحة', 'من غير عنوان ولا موبايل ولا اسم المريض ولا حالته');
select t.throws(format('select public_pharmacy_step(%L, ''delivered'')', :'pt'), 'اتعملت خلاص', 'ماتقولش وصل قبل ما تقبل');
select t.lives(format('select public_pharmacy_step(%L, ''accept'')', :'pt'), 'الصيدلية قبلت');
select t.eq(public_pharmacy_order(:'pt') -> 'deliver_to' ->> 'address', 'فيلا 12، شارع التسعين', 'وساعتها العنوان يظهر');
select t.ok(public_pharmacy_order(:'pt')::text !~ 'الحاج علي|قرحة', 'ولسه من غير اسم المريض وحالته');
reset role; select t.login(:'admin');
select t.throws(format('select supply_set_pharmacy(%L, %L)', :'o1', :'ph2'), 'مابقاش ينفع', 'بعد القبول الطلب مايتنقلش');
select t.login(:'owner');
select t.ok(request_delete_check(:'rid') ->> 'blocked' ~ 'مستلزمات|واخد', 'طلب مستلزماته عند الصيدلية مايتمسحش');
set role anon; select t.anon();
select public_pharmacy_step(:'pt', 'on_the_way'); select public_pharmacy_step(:'pt', 'delivered');
select t.ok(public_pharmacy_order(:'pt') -> 'deliver_to' = 'null', 'بعد التوصيل العنوان بيختفي من لينك الصيدلية');
select t.throws(format('select public_supply_received(%L, %L, false, '' '')', :'tok', :'o1'), 'اكتب المشكلة', 'المشكلة لازم تتكتب');
select t.lives(format('select public_supply_received(%L, %L, false, ''ناقص علبة جوانتي'')', :'tok', :'o1'), 'الأهل بلّغوا عن نقص');
reset role;
select t.eq((select string_agg(type, ',' order by id) from supply_order_events where order_id = :'o1'), 'supplies_ready,supplies_sent,supplies_accepted,supplies_on_the_way,supplies_delivered,supplies_problem', 'كل خطوة متسجلة');
select t.login(:'admin'); set role authenticated;
select t.eq(pg_temp.kinds(), 'supply_problem', 'والمشكلة في قايمة الإدارة');
select supply_close_problem(:'o1');
select t.eq(pg_temp.kinds(), null::text, 'وبتتشال لما تتقفل');
select t.throws(format('select settle_pharmacy(%L, 5)', :'ph1'), 'المبلغ اتغيّر', 'المحاسبة على مبلغ غلط بتترفض');
select t.lives(format('select settle_pharmacy(%L, 10)', :'ph1'), 'الصيدلية حاسبت');
select t.throws(format('select settle_pharmacy(%L, 10)', :'ph1'), 'مفيش مستحقات', 'ومرة واحدة بس');
reset role;

-- the pharmacy says no: the next one, at its own price, and the family is asked again
select pg_temp.book('01055550002', 'الحاجة زينب') as v2 \gset
select r.track_token as tok2 from requests r join visits v on v.request_id = r.id where v.id = :'v2' \gset
select t.login(:'mona'); select request_supplies(:'v2', :'list1') as o2 \gset
select t.anon(); select public_supply_answer(:'tok2', :'o2', true, 205);
select pharmacy_token as pt2 from supply_orders where id = :'o2' \gset
select public_pharmacy_step(:'pt2', 'decline', 'out_of_stock');
select t.eq((select pharmacy_id from supply_orders where id = :'o2'), :'ph2'::uuid, 'اعتذرت: الطلب راح لأقرب صيدلية بعدها');
select t.eq((select status || ' ' || total from supply_orders where id = :'o2'), 'waiting_family 198.00', 'بسعرها هي، ومستني موافقة الأهل من جديد');
select t.ok(public_pharmacy_order(:'pt2') is null, 'ولينك الصيدلية الأولى بطل');
select public_supply_answer(:'tok2', :'o2', true, 198);
select pharmacy_token as pt3 from supply_orders where id = :'o2' \gset
select public_pharmacy_step(:'pt3', 'decline', 'closed');
select t.eq((select status from supply_orders where id = :'o2'), 'needs_pharmacy', 'الاتنين اعتذروا: الإدارة تختار، والبعيدة مابتتاختارش لوحدها');
select t.eq(jsonb_array_length(public_supplies(:'tok2')), 1, 'والأهل لسه شايفين إننا بندوّر');
select t.login(:'admin');
select t.eq(pg_temp.kinds(), 'supply_pharmacy', 'وفي قايمة الإدارة');
select t.lives(format('select supply_set_pharmacy(%L, (select id from partners where code = ''FARX''))', :'o2'), 'الإدارة تقدر تختار البعيدة');
select t.throws(format('select supply_set_pharmacy(%L, (select id from partners where code = ''OFFX''))', :'o2'), 'مش عندها', 'مش الموقوفة');

-- nobody has it all
select pg_temp.book('01055550003', 'الحاج سيد') as v3 \gset
select r.track_token as tok3 from requests r join visits v on v.request_id = r.id where v.id = :'v3' \gset
select t.login(:'mona'); select request_supplies(:'v3', ('[{"id":' || :diaper || ',"qty":1}]')::jsonb) as o3 \gset
select t.eq((select status from supply_orders where id = :'o3'), 'needs_pharmacy', 'صنف مالوش سعر: الإدارة تتصرف');
select t.eq(jsonb_array_length(public_supplies(:'tok3')), 0, 'والأهل مايشوفوش طلب من غير سعر');
select t.login(:'admin'); select supply_cancel(:'o3', 'مش متوفر');
select t.throws(format('select supply_cancel(%L)', :'o3'), 'مقفول خلاص', 'والإلغاء مرة واحدة');

-- management moves an order the pharmacy already has: that pharmacy is told to stop
select t.anon(); select public_supply_answer(:'tok2', :'o2', true, (select total from supply_orders where id = :'o2'));
select t.login(:'admin');
select t.throws(format('select supply_set_pharmacy(%L, (select id from partners where code = ''FARX''))', :'o2'), 'عند الصيدلية دي فعلاً', 'النقل لنفس الصيدلية مالوش معنى');
select supply_set_pharmacy(:'o2', :'ph1');
select t.eq(pg_temp.last('supplies_moved') -> 'pharmacy' ->> 'name', 'بعيدة', 'الصيدلية القديمة بتعرف إن الطلب اتنقل');
select t.ok(pg_temp.last('supplies_moved') -> 'pharmacy' ->> 'token' is null, 'من غير لينك');

-- the request itself is cancelled
select pg_temp.book('01055550004', 'الحاج سمير') as v5 \gset
select r.track_token as tok5, r.id as rid5 from requests r join visits v on v.request_id = r.id where v.id = :'v5' \gset
select t.login(:'mona'); select request_supplies(:'v5', :'list1') as o5 \gset
begin;
alter table requests disable trigger requests_cancel_supplies; update requests set status = 'cancelled' where id = :'rid5';
select t.anon(); select t.throws(format('select public_supply_answer(%L, %L, true, 205)', :'tok5', :'o5'), 'الخدمة اتلغى', 'الأهل مايوافقوش على مستلزمات لطلب ملغي');
rollback;
update requests set status = 'cancelled' where id = :'rid5';
select t.eq((select status from supply_orders where id = :'o5'), 'cancelled', 'إلغاء الطلب بيقفل المستلزمات اللي لسه ماتوافقش عليها');
select t.eq((select note from supply_order_events where order_id = :'o5' and type = 'supplies_cancelled'), 'waiting_family', 'ومسجل كان واصل لفين');
select pg_temp.book('01055550005', 'الحاج فتحي') as v6 \gset
select r.track_token as tok6, r.id as rid6 from requests r join visits v on v.request_id = r.id where v.id = :'v6' \gset
select t.login(:'mona'); select request_supplies(:'v6', :'list1') as o6 \gset
select t.anon(); select public_supply_answer(:'tok6', :'o6', true, 205); update requests set status = 'cancelled' where id = :'rid6';
select t.eq((select status from supply_orders where id = :'o6'), 'sent', 'اللي اتوافق عليه بيفضل مع الإدارة');
select public_pharmacy_step((select pharmacy_token from supply_orders where id = :'o6'), 'decline', 'closed');
select t.eq((select status from supply_orders where id = :'o6'), 'cancelled', 'ولو الصيدلية اعتذرت، مابنسألش الأهل تاني');

-- timers
select t.anon(); select public_supply_answer(:'tok2', :'o2', true, (select total from supply_orders where id = :'o2'));
update supply_orders set approved_at = now() - interval '40 minutes' where id = :'o2';
select run_supply_timers(); select run_supply_timers();
select t.eq((select string_agg(type, ',' order by type) from supply_order_events where order_id = :'o2' and type in ('supplies_remind_pharmacy', 'supplies_silent')), 'supplies_remind_pharmacy,supplies_silent', 'الصيدلية ساكتة: تذكير ثم الإدارة، مرة لكل واحد');
select t.login(:'admin'); select t.eq(pg_temp.kinds(), 'supply_silent', 'وتظهر في القايمة');
select t.anon(); select public_pharmacy_step((select pharmacy_token from supply_orders where id = :'o2'), 'accept');
update supply_orders set accepted_at = now() - interval '2 hours' where id = :'o2';
select run_supply_timers();
select t.login(:'admin'); select t.eq(pg_temp.kinds(), 'supply_late', 'اتأخرت بعد القبول: تنبيه');
select supply_cancel(:'o2', 'اتأخرت');
select t.login(:'mona'); select request_supplies(:'vt', :'list1') as o4 \gset
update supply_orders set offered_at = now() - interval '3 days' where id = :'o4'; select run_supply_timers();
select t.eq((select status from supply_orders where id = :'o4'), 'expired', 'الأهل ماردوش يومين: يتقفل');

-- trial messages, and who may call what
select t.login(:'owner'); select set_supplies_mode('trial');
delete from supply_orders where id = :'o4';
select t.login(:'mona'); select request_supplies(:'vt', :'list1');
select t.eq(pg_temp.last('supplies_ready') ->> 'trial', 'true', 'رسايل التجربة متعلّمة');
set role anon; select t.anon();
select t.eq((select count(*)::int from supply_orders) + (select count(*)::int from pharmacy_prices), 0, 'الزائر مايقراش الجداول');
set role authenticated; select t.login(:'admin');
select t.throws('update supply_orders set total = 1', 'permission', 'والطلب مايتعدلش من برّه الخطوات، حتى من الإدارة');
reset role;
select t.ok(not has_function_privilege('anon', 'request_supplies(uuid, jsonb)', 'execute') and not has_function_privilege('anon', 'admin_supplies()', 'execute')
  and not has_function_privilege('authenticated', 'supply_offer(uuid, uuid)', 'execute') and not has_function_privilege('authenticated', 'supply_candidates(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'run_supply_timers()', 'execute'), 'الدوال الداخلية مقفولة');
set role authenticated; select t.login(:'mona');
select t.throws('select admin_supplies()', 'Only management', 'الممرض مايفتحش صفحة الإدارة');
select t.eq((select count(*)::int from pharmacy_prices), 0, 'ولا يشوف أسعار الصيدليات');
reset role; select t.login(:'admin');
select t.ok(admin_supplies()::text !~ 'pharmacy_token', 'صفحة الإدارة من غير لينك الصيدلية السري');
select t.throws('update partners set customer_discount = 0.3, supply_discount = 0.2 where code = ''NOORX''', 'partners_supply_terms', 'خصم العميل مايزيدش عن خصم الصيدلية');
select set_config('request.jwt.claim.sub', '', false);
