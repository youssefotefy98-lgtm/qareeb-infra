-- Who can read what. Runs as the real roles the website uses (anon = visitor, authenticated = logged-in user).
-- visitor
set role anon; select t.anon();
select t.eq((select count(*)::int from customers), 0, 'زائر: مايشوفش العملاء');
select t.eq((select count(*)::int from patients), 0, 'زائر: مايشوفش المرضى');
select t.eq((select count(*)::int from requests), 0, 'زائر: مايشوفش الطلبات');
select t.eq((select count(*)::int from payments), 0, 'زائر: مايشوفش المدفوعات');
select t.eq((select count(*)::int from nurses), 0, 'زائر: مايشوفش بيانات الممرضين');
select t.eq((select count(*)::int from applicants), 0, 'زائر: مايشوفش المتقدمين');
select t.eq((select count(*)::int from activity_log), 0, 'زائر: مايشوفش سجل النشاط');
select t.eq((select count(*)::int from settings where key ilike '%secret%' or key ilike '%url%'), 0, 'زائر: مايشوفش الأسرار ولا لينكات n8n');
select t.throws($$update services set active = false$$, 'permission|denied|row-level', 'زائر: مايعدلش الخدمات') ;
select t.ok((select (public_track(track_token)) ? 'payment' from requests limit 1) is null, 'زائر: مايوصلش لطلب من غير اللينك بتاعه');
select t.eq(public_track(gen_random_uuid()), null::jsonb, 'لينك متابعة غلط: مفيش بيانات');
reset role;
-- a nurse (Karim)
set role authenticated; select t.login('00000000-0000-0000-0000-0000000000b2');
select t.eq((select count(*)::int from customers), 0, 'ممرض: مايشوفش أرقام العملاء');
select t.eq((select count(*)::int from payments), 0, 'ممرض: مايشوفش المدفوعات');
select t.eq((select count(*)::int from payouts where nurse_id <> '10000000-0000-0000-0000-000000000002'), 0, 'ممرض: مايشوفش مستحقات زمايله');
select t.eq((select count(*)::int from nurses where id <> '10000000-0000-0000-0000-000000000002'), 0, 'ممرض: مايشوفش بيانات زمايله');
select t.eq((select count(*)::int from nurse_documents where nurse_id <> '10000000-0000-0000-0000-000000000002'), 0, 'ممرض: مايشوفش ورق زمايله');
select t.eq((select count(*)::int from applicants), 0, 'ممرض: مايشوفش المتقدمين');
select t.eq((select count(*)::int from activity_log), 0, 'ممرض: مايشوفش سجل النشاط');
select t.eq((select count(*)::int from settings where key ilike '%secret%'), 0, 'ممرض: مايشوفش الأسرار');
select t.eq((select count(*)::int from requests r where not exists (select 1 from offers o where o.request_id = r.id and o.nurse_id = '10000000-0000-0000-0000-000000000002') and not exists (select 1 from visits v where v.request_id = r.id and v.nurse_id = '10000000-0000-0000-0000-000000000002')), 0, 'ممرض: يشوف بس الطلبات اللي اتعرضت عليه');
update nurses set points = 99999 where id = '10000000-0000-0000-0000-000000000002';
select t.eq((select points from nurses where id = '10000000-0000-0000-0000-000000000002') < 99999, true, 'ممرض: مايقدرش يعدّل نقطه بنفسه');
select t.throws($$select confirm_move((select id from offers limit 1))$$, 'management', 'ممرض: مايأكدش زيارة');
select t.throws($$select record_refund((select id from requests limit 1), 1, 'cash', null)$$, 'management', 'ممرض: مايسجلش استرداد');
select t.throws($$select decide_applicant((select id from applicants limit 1), true, null, null)$$, 'management|مش موجود', 'ممرض: مايقبلش متقدمين');
reset role;
-- management sees the work
set role authenticated; select t.login('00000000-0000-0000-0000-00000000000d');
select t.ok((select count(*) from requests) > 0, 'الإدارة: شايفة الطلبات');
select t.ok((select count(*) from applicants) > 0, 'الإدارة: شايفة المتقدمين');
select t.ok((select count(*) from payments) > 0, 'الإدارة: شايفة المدفوعات');
reset role;
-- phone numbers are unique across accounts (the team page reports this in Arabic)
select t.throws($$insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000e1'); insert into profiles (id, role, full_name, phone) values ('00000000-0000-0000-0000-0000000000e1','admin','تجربة','01100000002')$$, 'profiles_phone_key', 'رقم موبايل متسجل على حساب تاني مايتكررش');
-- every important action leaves a trace
select t.ok((select count(*) from activity_log) > 0, 'سجل النشاط شغال');
