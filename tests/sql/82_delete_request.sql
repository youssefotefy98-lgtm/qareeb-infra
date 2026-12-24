-- Deleting a request: the owner only, never one a nurse is going to, and nothing left behind.
\set owner '00000000-0000-0000-0000-00000000000a'
\set admin '00000000-0000-0000-0000-00000000000d'
create function pg_temp.book(p_phone text) returns uuid language plpgsql as $$ declare b jsonb; begin
  b := public_book('عميل المسح', p_phone, 'مريض المسح', 60::smallint, 'male', 'المعادي', (select id from zones where name_ar='القاهرة'), 3::smallint, now() + interval '1 day', false, null, null, null, null, null, true, 'المعادي', 30.0, 31.2, null, null);
  return (select id from requests where track_token = (b ->> 'token')::uuid); end $$;
-- every table that points at a request or a visit is either removed with it or handled in delete_request
select t.eq((select string_agg(conrelid::regclass::text, ',' order by conrelid::regclass::text) from pg_constraint
  where contype = 'f' and confrelid in ('requests'::regclass, 'visits'::regclass) and confdeltype = 'a'), 'commissions,complaints,invoices,points_ledger,violations', 'مفيش جدول جديد متعلق بالطلب ومش محسوب في المسح');
-- who
select pg_temp.book('01077770001') as a \gset
set role anon; select t.anon();
select t.throws(format('select delete_request(%L)', :'a'), 'permission', 'زائر مايمسحش');
reset role; set role authenticated; select t.login('00000000-0000-0000-0000-0000000000b2');
select t.throws(format('select delete_request(%L)', :'a'), 'للمدير', 'الممرض مايمسحش');
select t.login(:'admin');
select t.throws(format('select delete_request(%L)', :'a'), 'للمدير', 'الإدارة تلغي بس، المسح للمدير');
select t.login(:'owner');
-- a new request goes, with the customer when asked
select t.lives(format('select delete_request(%L, true)', :'a'), 'المدير يمسح طلب جديد');
select t.eq((select count(*)::int from requests where id = :'a'), 0, 'الطلب اتمسح');
select t.eq((select count(*)::int from offers where request_id = :'a'), 0, 'وعروضه');
select t.eq((select count(*)::int from customers where phone = '01077770001'), 0, 'وملف العميل');
select t.eq((select count(*)::int from activity_log where action = 'requests.delete' and target = :'a'), 1, 'والمسح متسجل في سجل النشاط');
select t.throws(format('select delete_request(%L)', :'a'), 'اتمسح', 'مسح مرتين بيقول إنه اتمسح');
reset role;
-- a customer with another request keeps the file even when asked
select pg_temp.book('01077770002') as b \gset
select pg_temp.book('01077770002') as c \gset
select t.login(:'owner');
select t.eq(delete_request(:'b', true) ->> 'customer_deleted', 'false', 'عميل عليه طلب تاني: ملفه يفضل');
select t.eq((select count(*)::int from requests where id = :'c'), 1, 'والطلب التاني يفضل');
-- a nurse took it: cancel first
select set_request_price(:'c', 400, null);
select o.id as oid, n.profile_id as nurse from offers o join nurses n on n.id = o.nurse_id where o.request_id = :'c' and o.status = 'sent' limit 1 \gset
select t.login(:'nurse'); select respond_offer(:'oid', true); select t.login(:'owner');
select t.throws(format('select delete_request(%L)', :'c'), 'الغي الطلب الأول', 'ممرض واخد الطلب: لازم يتلغى الأول');
select cancel_request(:'c', 'qareeb', 'تجربة');
select t.lives(format('select delete_request(%L)', :'c'), 'بعد الإلغاء يتمسح');
select t.eq((select count(*)::int from customers where phone = '01077770002'), 1, 'من غير ما يطلب، ملف العميل يفضل');
reset role;
-- a finished, paid request: money, points, invoice and the open nurse account all follow
select pg_temp.book('01077770003') as d \gset
select t.login(:'owner');
select set_request_price(:'d', 500, null);
select o.id as oid, n.profile_id as nurse, n.id as nid from offers o join nurses n on n.id = o.nurse_id where o.request_id = :'d' and o.status = 'sent' limit 1 \gset
select t.login(:'nurse'); select respond_offer(:'oid', true); select t.login(:'owner');
insert into payments (request_id, amount, method, source, status, receipt_path) values (:'d', 500, 'instapay', 'admin', 'pending', 'r/test.jpg');
select review_payment((select id from payments where request_id = :'d'), true, null, null);
select confirm_move(:'oid');
select id as vid from visits where request_id = :'d' \gset
update visits set starts_at = '2031-03-10 10:00+02', ends_at = '2031-03-10 11:00+02', status = 'completed' where id = :'vid';
update requests set status = 'completed' where id = :'d';
insert into points_ledger (nurse_id, reason, points, visit_id) values (:'nid', 'test', 5, :'vid');
select generate_payouts('2031-03-10');
select t.eq((select count(*)::int from payouts where nurse_id = :'nid' and '2031-03-10' between period_start and period_end), 1, 'للممرض مستحقات عن الزيارة');
update payouts set status = 'paid' where nurse_id = :'nid' and '2031-03-10' between period_start and period_end;
select t.throws(format('select delete_request(%L)', :'d'), 'قبض', 'الممرض قبض: مايتمسحش');
update payouts set status = 'open' where nurse_id = :'nid' and '2031-03-10' between period_start and period_end;
select t.eq((request_delete_check(:'d') ->> 'paid')::numeric, 500::numeric, 'بيقول للمدير فيه كام مدفوع');
select delete_request(:'d', true) as res \gset
select t.eq((:'res'::jsonb) #>> '{files,payment-receipts,0}', 'r/test.jpg', 'صورة التحويل تتمسح معاه');
select t.eq((select count(*)::int from visits where id = :'vid') + (select count(*)::int from points_ledger where visit_id = :'vid') + (select count(*)::int from invoices where request_id = :'d') + (select count(*)::int from payments where request_id = :'d'), 0, 'مفيش زيارة ولا نقط ولا فاتورة ولا دفعة باقية');
select t.eq((select count(*)::int from payouts where nurse_id = :'nid' and '2031-03-10' between period_start and period_end), 0, 'والمستحقات اتشالت');
