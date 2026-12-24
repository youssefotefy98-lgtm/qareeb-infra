-- The service catalogue: names, what each includes, and the services added to match the market.
select t.eq((select count(*)::int from services where name_ar like '%كير%'), 0, 'مفيش "كير للمريض": الخدمة اسمها مساعد تمريض');
select t.ok(exists (select 1 from services where name_ar = 'مساعد تمريض' and active), 'خدمة "مساعد تمريض" موجودة وشغالة');
select t.eq((select count(*)::int from services where active and coalesce(trim(description), '') = ''), 0, 'كل خدمة شغالة ليها وصف بيقول بتشمل إيه');
select t.ok((select count(*) from services where active and name_ar in ('تركيب أو تغيير الرايل', 'جلسة بخار (نيبولايزر)')) = 2, 'الرايل وجلسة البخار شغالين');
select t.eq((select count(*)::int from services s where active and not exists (select 1 from price_rules r where r.service_id = s.id)), 0, 'كل خدمة شغالة ليها سعر مبدئي');
select t.eq((select count(*)::int from services s where active and (select total from quote_price(s.id, (select id from zones where name_ar='القاهرة'), null, false, current_date)) is null), 0, 'السعر المبدئي بيتحسب لكل خدمة');
select t.eq((select count(*)::int from services where active and name_ar ~ '(عينة|المولود|علامات حيوية)'), 0, 'سحب العينات والأم والمولود والضغط والسكر متوقفين');
select t.throws($$select public_book('نهى','01088887776','الحاجة سعاد',78::smallint,'female','الزمالك',(select id from zones where name_ar='القاهرة'),(select id from services where name_ar='سحب عينة تحاليل في البيت'),now()+interval '2 days',false,null,null,null,null,null,true,'الزمالك',30.06,31.22,null,null)$$, 'الخدمة مش متاحة', 'محدش يقدر يحجز خدمة متوقفة');
-- a visitor reads names and descriptions, never prices
set role anon; select t.anon();
select t.ok((select count(*) from services where active and description is not null) >= 13, 'زائر يشوف الخدمات بوصفها');
reset role;
-- booking a new service works end to end (estimate, offers to the right nurses)
select public_book('نهى','01088887777','الحاجة سعاد',78::smallint,'female','الزمالك',(select id from zones where name_ar='القاهرة'),(select id from services where name_ar='تركيب أو تغيير الرايل'),now()+interval '2 days',false,null,null,null,null,null,true,'الزمالك',30.06,31.22,null,null) as b \gset
select t.ok((select total > 0 and price_confirmed_at is null from requests where track_token=(:'b'::jsonb->>'token')::uuid), 'حجز رايل: سعر مبدئي ومستني المراجعة');
select t.ok(not exists (select 1 from offers o join nurses n on n.id=o.nurse_id join requests r on r.id=o.request_id where r.track_token=(:'b'::jsonb->>'token')::uuid and n.category='aide'), 'الرايل مايروحش لمساعد تمريض');
