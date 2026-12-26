-- A number the family typed into free text never reaches the nurse; management still reads it.
\set mona '00000000-0000-0000-0000-0000000000b1'
select t.eq(no_phone('شارع 9 عمارة 15 شقة 3، موبايل 01012345678'), 'شارع 9 عمارة 15 شقة 3، موبايل [رقم مخفي]', 'موبايل في العنوان بيتخفي والعنوان يفضل');
select t.ok(no_phone(x) !~ '[0-9٠-٩]{4}', 'بيتخفي: ' || x) from unnest(array['010 1234 5678', '+20 10 1234 5678', '00201012345678', '٠١٠١٢٣٤٥٦٧٨', '0111-234-5678', '27354321', '+966501234567', '0101234 5678']) x;
select t.eq(no_phone(x), x, 'مابيتلمسش: ' || x) from unnest(array['ضغط 140/90 وسكر 210', 'عمارة 125 الدور 10 شقة 1002', 'عملية 2021-05-12', 'حقنة 1000 مجم كل 12 ساعة', 'جلسة 1 من 10']) x;
select t.ok(no_phone(null) is null, 'فاضي يفضل فاضي');
select v.id as vid, v.request_id as rid, r.patient_id as pid from visits v join requests r on r.id = v.request_id
  where v.nurse_id = '10000000-0000-0000-0000-000000000001' and v.status not in ('completed', 'cancelled', 'no_show') order by v.starts_at limit 1 \gset
update patients set address = 'شارع التحرير 5، كلمني 01099998888', diagnosis = 'جرح، ابنه 01099998888', full_name = 'حاجة منى 01099998888' where id = :'pid';
update requests set admin_note = 'رقم البيت 0233334444' where id = :'rid';
select t.login(:'mona');
select t.ok((select x::text !~ '01099998888|0233334444' and x.address ~ 'شارع التحرير 5' from my_visits(true) x where x.visit_id = :'vid'), 'زيارات الممرضة من غير أي رقم للأسرة');
select t.ok(not exists (select 1 from my_visits(true) x where x::text ~ '010[0-9]{8}'), 'مفيش موبايل في أي زيارة عندها');
select t.eq((select address from patients where id = :'pid'), 'شارع التحرير 5، كلمني 01099998888', 'الإدارة لسه شايفة المكتوب');
