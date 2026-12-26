-- Attacks that must fail. Each one is written the way it would really be sent: straight to the database API, not through our screens.
\set own '''00000000-0000-0000-0000-00000000000a'''
\set adm '''00000000-0000-0000-0000-00000000000d'''
\set kar '''00000000-0000-0000-0000-0000000000b2'''
\set karn '''10000000-0000-0000-0000-000000000002'''
select id as cairo from zones where name_ar = 'القاهرة' \gset
select id as svc from services where active and kind = 'quick' order by id limit 1 \gset

-- visitors: only the catalogue, and only the functions the public pages use
select t.eq((select string_agg(distinct relname, ',' order by relname) from t.visitor_tables), 'packages,services,zones', 'زائر: مفتوحله 3 جداول بس، قايمة الخدمات والباقات والمناطق');
select t.eq((select count(*)::int from t.visitor_tables where p <> 'select'), 0, 'زائر: مايكتبش في أي جدول مباشرة');
select t.eq((select string_agg(p.proname, ',' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.prorettype <> 'trigger'::regtype
  and has_function_privilege('anon', p.oid, 'execute')
  and p.proname not in ('is_staff', 'is_owner', 'can_see_prices', 'current_nurse_id', 'current_partner_id', 'current_customer_id', 'current_role_name', 'deposit_for')
  and p.proname not like 'public\_%'), 'book_interview,book_orientation,interview_slots,orientation_slots,set_request_origin', 'زائر: مفيش وظيفة جديدة اتفتحت بالغلط');
select t.eq((select count(*)::int from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity), 0, 'كل الجداول عليها قفل الصفوف');
set role anon; select t.anon();
select t.throws($$select submit_payment(gen_random_uuid(), 10, 'instapay', 'x', 'someone/else.jpg', 'customer')$$, 'permission', 'زائر: مايسجلش تحويل من ورا السيرفر');
reset role;

-- a management member
set role authenticated; select t.login(:adm);
select t.throws($$update profiles set is_owner = true where id = auth.uid()$$, 'permission', 'إدارة: ماتخليش نفسها المدير');
select t.throws($$delete from requests$$, 'permission', 'إدارة: ماتمسحش الطلبات من ورا زرار الحذف');
select t.throws($$delete from customers$$, 'permission', 'إدارة: ماتمسحش العملاء مباشرة');
select t.eq((select count(*)::int from settings where key like 'n8n%'), 0, 'إدارة: ماتشوفش سر n8n ولا عنوانه');
select t.throws($$insert into settings (key, value) values ('n8n_event_url', '"https://evil.example"') on conflict (key) do update set value = excluded.value$$, 'row-level', 'إدارة: ماتحولش بيانات المرضى لعنوان تاني');
select t.lives($$insert into settings (key, value) values ('auto_offer_count', '3') on conflict (key) do update set value = excluded.value$$, 'إدارة: الإعدادات العادية لسه بتتحفظ');
select t.ok((select count(*) from profiles) > 1, 'إدارة: لسه شايفة أسماء الفريق');
reset role;

-- a nurse
set role authenticated; select t.login(:kar);
select t.throws($$insert into nurse_documents (nurse_id, kind, file_path, verified) values ('10000000-0000-0000-0000-000000000002', 'license', auth.uid() || '/a.jpg', true)$$, 'row-level', 'ممرض: مايعتمدش ورقه بنفسه');
select t.throws($$insert into nurse_documents (nurse_id, kind, file_path) values ('10000000-0000-0000-0000-000000000002', 'license', '00000000-0000-0000-0000-0000000000b1/a.jpg')$$, 'row-level', 'ممرض: مايحطش ملف حد تاني');
select t.lives($$insert into nurse_documents (nurse_id, kind, file_path) values ('10000000-0000-0000-0000-000000000002', 'other', auth.uid() || '/a.jpg')$$, 'ممرض: لسه بيرفع ورقه عادي');
select t.lives($$delete from nurse_documents where kind = 'other' and nurse_id = '10000000-0000-0000-0000-000000000002'$$, 'ممرض: لسه بيمسح ورقة ماتراجعتش');
select t.throws($$insert into shift_reports (visit_id, nurse_id) select id, nurse_id from visits where nurse_id = current_nurse_id() limit 1$$, 'row-level|permission', 'ممرض: مايكتبش تقرير من ورا الشاشة') where exists (select 1 from visits where nurse_id = current_nurse_id());
select t.throws($$select sessions_scope(gen_random_uuid(), 'rest')$$, 'permission', 'ممرض: مايستخدمش الوظايف الداخلية');
select t.ok(current_nurse_id() is not null, 'ممرض شغال: داخل عادي');
reset role;
-- stopped accounts lose access at once, with the sign-in they already hold
update nurses set status = 'banned' where id = :karn;
set role authenticated; select t.login(:kar);
select t.ok(current_nurse_id() is null, 'ممرض موقوف: دخوله بيقف في ساعتها');
select t.eq((select count(*)::int from my_visits(true)), 0, 'ممرض موقوف: مايشوفش عنوان ولا اسم مريض');
reset role; update nurses set status = 'approved' where id = :karn;
update auth.users set banned_until = now() + interval '1 year' where id = :adm;
set role authenticated; select t.login(:adm);
select t.eq((select count(*)::int from patients), 0, 'إدارة موقوفة: ماتشوفش المرضى حتى لو لسه داخلة');
reset role; update auth.users set banned_until = null where id = :adm;

-- a stranger who knows a phone number
set role anon; select t.anon();
select public_apply('ندى', '01155559001', 'female', 'aide', null, null, 1::smallint, '{}', array[:cairo]::smallint[], '', '') \g /dev/null
select t.eq((public_apply('حد تاني', '01155559001', 'female', 'aide', null, null, 1::smallint, '{}', array[:cairo]::smallint[], '', '')) ? 'token', false, 'رقم متقدم معروف: مايفتحش صفحته');
select public_book('سامية', '01066661234', 'الحاج سمير', 70::smallint, 'male', 'شارع 9 عمارة 5 المعادي', :cairo::smallint, :svc::smallint, now() + interval '2 days', false, 'سكر', 'بنسلين', null, null, null, true) as b1 \gset
select public_book('حد تاني', '01066661234', 'الحاج سمير', 70::smallint, 'male', 'عنوان غلط خالص في حتة تانية', :cairo::smallint, :svc::smallint, now() + interval '3 days', false, null, 'مفيش', null, null, null, true) as b2 \gset
reset role;
select t.eq((select p.address || '|' || p.allergies from requests r join patients p on p.id = r.patient_id where r.track_token = (:'b1'::jsonb ->> 'token')::uuid), 'شارع 9 عمارة 5 المعادي|بنسلين', 'حجز جديد برقم حد: مايغيرش عنوان ولا حساسية المريض في الطلب المفتوح');
set role anon;
select public_book('سامية', '01066661234', 'الحاج سمير', null, null, 'شارع 9 عمارة 5 المعادي', :cairo::smallint, :svc::smallint, now() + interval '4 days', false, null, null, null, null, null, true) as b3 \gset
reset role;
select t.eq((select count(distinct patient_id)::int from requests where track_token in ((:'b1'::jsonb ->> 'token')::uuid, (:'b3'::jsonb ->> 'token')::uuid)), 1, 'نفس المريض ونفس العنوان: نفس الملف');

-- floods, with the visitor's own typing at the left of the address list
create function pg_temp.flood(n int, ip text) returns int language plpgsql as $$
declare ok int := 0;
begin
  for i in 1 .. n loop
    perform set_config('request.headers', jsonb_build_object('x-forwarded-for', '9.9.9.' || i || ', ' || ip || ', 172.18.0.5')::text, true);
    begin
      perform public_apply('تجربة ' || i, '0109' || lpad((abs(hashtext(ip)) % 1000 * 100 + i)::text, 7, '0'), 'female', 'aide', null, null, 1::smallint, '{}', array[(select id from zones where name_ar = 'القاهرة')]::smallint[], '', '');
      ok := ok + 1;
    exception when others then null; end;
  end loop;
  return ok;
end $$;
select t.eq(pg_temp.flood(12, '41.33.10.7'), 8, 'نفس الشبكة: 8 في الساعة وبعدها يقف، حتى لو زوّر العنوان');
select t.eq(pg_temp.flood(2, '41.33.10.8'), 2, 'شبكة تانية: مش متأثرة');
select t.eq((select count(*)::int from public_form_hits where ip <<= '9.9.9.0/24'), 0, 'العنوان المزوّر مابيتحسبش');
