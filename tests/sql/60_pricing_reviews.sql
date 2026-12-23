-- Case-based pricing, hidden prices, and published reviews.
\set admin '00000000-0000-0000-0000-00000000000d'
-- visitors cannot read prices from the API
set role anon; select t.anon();
select t.throws($$select * from public_quote(1::smallint, (select id from zones where name_ar='القاهرة'), false)$$, 'management|permission', 'زائر مايقدرش يجيب سعر خدمة');
select t.throws($$select * from public_packages(null)$$, 'management|permission', 'زائر مايقدرش يجيب أسعار الباقات');
select t.throws($$select * from quote_price(1::smallint, null::smallint, null::uuid, false, current_date)$$, 'permission', 'زائر مايقدرش يوصل لحساب السعر الداخلي');
select t.throws($$select * from packages_priced(null)$$, 'permission', 'زائر مايوصلش للنسخة اللي فيها أسعار');
select t.ok((select count(*) from public_package_list(null)) = 18, 'زائر يشوف الباقات من غير أسعار');
select t.ok(not exists (select 1 from information_schema.columns where table_name='services' and column_name ilike '%price%'), 'جدول الخدمات مفيهوش أسعار');
reset role;
-- a nurse cannot read them either
set role authenticated; select t.login('00000000-0000-0000-0000-0000000000b2');
select t.throws($$select * from public_packages(null)$$, 'management', 'الممرض مايقدرش يجيب الأسعار');
reset role;
-- the chat (service role) can
select set_config('request.jwt.claim.role', 'service_role', false);
select t.ok((select count(*) from public_packages(null)) = 18, 'الشات يقدر يجيب الأسعار عشان يقولها للعميل');
select set_config('request.jwt.claim.role', '', false);
-- a harder case costs more and the nurse gets her share of it
select public_book('سمية','01099990000','الحاج عادل',82::smallint,'male','التجمع',(select id from zones where name_ar='القاهرة'),3::smallint,now()+interval '4 days',false,null,null,null,null,null,true,'التجمع',30.03,31.47,null,null) as b \gset
select id as rid from requests where track_token=(:'b'::jsonb->>'token')::uuid \gset
select estimate_total as est, estimate_nurse as estn from requests where id=:'rid' \gset
select t.login(:'admin');
select t.throws(format('select set_request_price(%L, 0)', :'rid'), 'السعر', 'سعر صفر مرفوض');
select t.lives(format('select set_request_price(%L, %s, %L)', :'rid', :est * 2, 'جرح سكري كبير'), 'الإدارة ترفع السعر لحالة أصعب');
select t.eq((select total from requests where id=:'rid'), (:est * 2)::numeric, 'السعر الجديد اتسجل');
select t.eq((select nurse_amount from requests where id=:'rid'), round(:estn * 2, 2), 'أجر الممرض زاد بنفس النسبة');
select t.eq((select company_amount + nurse_amount + coalesce(partner_amount,0) from requests where id=:'rid'), (:est * 2)::numeric, 'الأجزاء مجموعها = السعر');
select t.eq((select price_note from requests where id=:'rid'), 'جرح سكري كبير', 'سبب السعر متسجل');
-- an easier case costs less, the nurse's pay does not drop
select t.lives(format('select set_request_price(%L, %s)', :'rid', round(:est * 0.8)), 'الإدارة تقلل السعر');
select t.eq((select nurse_amount from requests where id=:'rid'), :estn::numeric, 'أجر الممرض مانزلش');
select t.eq((select discount_reason from requests where id=:'rid'), 'manual', 'التخفيض متسجل كخصم من الإدارة');
select t.throws(format('select set_request_price(%L, %s)', :'rid', round(:estn * 0.5)), 'أقل من أجر الممرض', 'مايتحطش سعر أقل من أجر الممرض');
select t.eq((select deposit_due from requests where id=:'rid'), 100.00, 'العربون اتحسب على السعر الجديد');
-- price cannot drop below what was already paid, nor change after the visit is confirmed
select record_payment(:'rid', 100, 'instapay');
select t.throws(format('select set_request_price(%L, 50)', :'rid'), 'دافع', 'السعر مايبقاش أقل من المدفوع');
select t.anon();
select t.throws(format('select set_request_price(%L, 9999)', :'rid'), 'management', 'زائر مايغيرش السعر');
-- a package: the final price covers all sessions and the first week is asked for
select public_book('سمية','01099990000','الحاج عادل',82::smallint,'male','التجمع',(select id from zones where name_ar='القاهرة'),3::smallint,now()+interval '5 days',false,null,null,null,null,null,true,'التجمع',30.03,31.47,null,(select id from packages where slug='wound-6')) as p \gset
select id as pid from requests where track_token=(:'p'::jsonb->>'token')::uuid \gset
select t.login(:'admin');
select set_request_price(:'pid', 3000);
select t.eq((select unit_price from requests where id=:'pid'), 500.00, 'سعر الجلسة = 3000 ÷ 6');
select t.eq((select deposit_due from requests where id=:'pid'), 2000.00, 'أول أسبوع (4 جلسات كل يومين) = 2000');
-- admin and phone bookings are final from the start
reset role;
select t.eq((select count(*)::int from requests where source in ('admin','phone') and price_confirmed_at is null), 0, 'حجوزات الإدارة والتليفون سعرها نهائي على طول');
-- reviews: only what management publishes, with first name and area only
select id as vid from visits where status='completed' limit 1 \gset
insert into ratings (visit_id, stars, comment) values (:'vid', 5, 'منى كانت ممتازة ومحترمة جداً') returning id as rt \gset
set role anon; select t.anon();
select t.eq((select count(*)::int from public_reviews(10)), 0, 'التقييم مايظهرش قبل موافقة الإدارة');
reset role;
select t.login(:'admin');
select t.lives(format('select publish_review(%L, true, null)', :'rt'), 'الإدارة تنشر التقييم');
set role anon; select t.anon();
select t.eq((select count(*)::int from public_reviews(10)), 1, 'التقييم المنشور ظاهر للزوار');
select t.ok((select bool_and(name not like '% %') from public_reviews(10)), 'بيظهر الاسم الأول بس');
select t.ok((select (public_stats()->>'visits')::int) > 0, 'عداد الزيارات الحقيقي شغال');
select t.eq((select count(*)::int from ratings), 0, 'زائر مايقراش جدول التقييمات نفسه');
reset role;
select t.login(:'admin');
select t.lives(format('select publish_review(%L, false, null)', :'rt'), 'الإدارة تخفي التقييم');
set role anon;
select t.eq((select count(*)::int from public_reviews(10)), 0, 'التقييم المخفي اختفى');
reset role;
