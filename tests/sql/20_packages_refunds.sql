-- Packages: price, discount, sessions, top-up reminder, and every refund rule in the policy.
\set admin '00000000-0000-0000-0000-00000000000d'
\set hoda '00000000-0000-0000-0000-0000000000b3'
select t.anon();
-- the price list (management only: visitors never see prices)
select t.login('00000000-0000-0000-0000-00000000000d');
select t.eq((select count(*)::int from public_packages(null)), 18, '18 باقة معروضة');
select t.ok((select bool_and(unit_price = round(single_price * (1 - discount), 2)) from public_packages(null)), 'سعر الجلسة في كل باقة = السعر العادي بعد الخصم');
select t.ok((select bool_and(total = unit_price * sessions) from public_packages(null)), 'إجمالي كل باقة = سعر الجلسة × عدد الجلسات');
select t.ok((select bool_and(discount > 0 and discount <= 0.25) from public_packages(null)), 'كل الخصومات بين 1% و 25%');
select t.eq((select first_payment from public_packages(null) where slug='wound-6'), (select unit_price * 4 from public_packages(null) where slug='wound-6'), 'جروح 6 جلسات كل يومين: أول دفعة = أول أسبوع (4 جلسات)');
select t.anon();
-- promo codes do not stack on a package
select t.throws($$select public_book('هالة','01077776666','الحاج سيد',80::smallint,'male','شارع الهرم',(select id from zones where name_ar='الجيزة'),10::smallint,now()+interval '1 day',false,null,null,null,'WELCOME50',null,true,'الهرم',30.04,31.23,null,(select id from packages where slug='aide-visits-week'))$$, 'كود|promo|خصم', 'كود الخصم مايتجمعش مع الباقة');
-- book a week of aide visits
select public_book('هالة','01077776666','الحاج سيد',80::smallint,'male','شارع الهرم',(select id from zones where name_ar='الجيزة'),10::smallint,now()+interval '1 day',false,null,null,null,null,null,true,'الهرم',30.04,31.23,null,(select id from packages where slug='aide-visits-week')) as b \gset
select id as rid from requests where track_token=(:'b'::jsonb->>'token')::uuid \gset
select t.eq((select sessions from requests where id=:'rid'), 7::smallint, 'الباقة 7 جلسات');
select t.eq((select total = unit_price * 7 from requests where id=:'rid'), true, 'الإجمالي = 7 × سعر الجلسة');
select t.eq((select discount_amount = single_price * 7 - total from requests where id=:'rid'), true, 'الخصم اتسجل = الفرق عن السعر العادي');
select t.eq((select deposit_due = total from requests where id=:'rid'), true, 'باقة أسبوع: المقدم = الحساب كله');
select t.eq((select nurse_amount + company_amount + coalesce(partner_amount,0) = subtotal from requests where id=:'rid'), true, 'نصيب الممرض + الشركة = الحساب');
select t.ok(exists (select 1 from offers where request_id=:'rid' and nurse_id='10000000-0000-0000-0000-000000000003'), 'العرض وصل لهدى (مساعد تمريض)');
-- pay, accept, confirm -> 7 visits, one per day
select t.login(:'admin');
select t.lives(format('select record_payment(%L, (select total from requests where id=%L), %L)', :'rid', :'rid', 'instapay'), 'الإدارة تسجل دفع الباقة');
select id as oid from offers where request_id=:'rid' and nurse_id='10000000-0000-0000-0000-000000000003' \gset
select t.login(:'hoda');
select t.lives(format('select respond_offer(%L, true)', :'oid'), 'هدى توافق');
select t.ok((select count(*) from my_offers()) >= 1, 'هدى شايفة العرض في عروضها');
select t.login(:'admin');
select t.ok(confirm_move(:'oid') is not null, 'تأكيد الباقة');
select t.eq((select count(*)::int from visits where request_id=:'rid'), 7, 'اتعمل 7 زيارات');
select t.eq((select array_agg(session_no order by starts_at) from visits where request_id=:'rid'), '{1,2,3,4,5,6,7}'::smallint[], 'الجلسات مترقمة 1 لـ 7 بالترتيب');
select t.eq((select count(distinct (starts_at at time zone 'Africa/Cairo')::date)::int from visits where request_id=:'rid'), 7, 'كل جلسة في يوم مختلف');
select t.eq((select sum(nurse_amount) from visits where request_id=:'rid'), (select nurse_amount from requests where id=:'rid'), 'مستحق الممرضة على الجلسات = مستحقها على الباقة');
-- two sessions done, then the customer cancels within 14 days
update visits set status='completed' where request_id=:'rid' and session_no in (1,2);
select t.eq((refund_quote(:'rid','customer')->>'refund')::numeric, (select total - unit_price*2 from requests where id=:'rid'), 'إلغاء خلال 14 يوم: يرجع كل اللي مااتنفذش بسعر الباقة');
update requests set created_at = now() - interval '20 days' where id=:'rid';
select t.eq((refund_quote(:'rid','customer')->>'refund')::numeric, (select total - single_price*2 from requests where id=:'rid'), 'إلغاء بعد 14 يوم: اللي اتنفذ يتحسب بالسعر العادي');
select t.eq((refund_quote(:'rid','qareeb')->>'refund')::numeric, (select total - unit_price*2 from requests where id=:'rid'), 'الإلغاء من رفيق هوم كير: اللي اتنفذ بس بسعر الباقة');
update requests set created_at = now() where id=:'rid';
select t.throws(format('select cancel_request(%L, %L, %L)', :'rid', 'customer', ''), 'سبب', 'الإلغاء لازم سبب');
select (cancel_request(:'rid', 'customer', 'سافروا')->>'refund')::numeric as refund \gset
select t.eq((select refund_due from requests where id=:'rid'), :'refund'::numeric, 'المبلغ المستحق للعميل اتسجل');
select t.ok(exists (select 1 from visit_events where request_id=:'rid' and type='refund_due'), 'الإدارة والعميل اتبلغوا بالاسترداد');
select t.eq((select count(*)::int from visits where request_id=:'rid' and status not in ('completed','cancelled')), 0, 'الجلسات الجاية اتلغت مع الطلب');
select t.throws(format('select cancel_request(%L, %L, %L)', :'rid', 'customer', 'تاني'), 'ملغي', 'مايتلغيش مرتين');
select t.throws(format('select record_refund(%L, 999999, %L)', :'rid', 'instapay'), 'أكتر من المدفوع', 'مايرجعش أكتر من المدفوع');
select t.lives(format('select record_refund(%L, %s, %L, %L)', :'rid', :'refund', 'instapay', 'اتحول'), 'الإدارة تسجل إنها رجعت الفلوس');
select t.eq((select paid_amount from requests where id=:'rid'), (select unit_price*2 from requests where id=:'rid'), 'المدفوع بعد الاسترداد = تمن الجلستين اللي اتنفذوا');
-- single visit: cancel before the nurse moves = everything back; after she moves = trip fee only
select t.anon();
select public_book('هالة','01077776666','الحاج سيد',80::smallint,'male','شارع الهرم',(select id from zones where name_ar='الجيزة'),1::smallint,now()+interval '1 day',false,null,null,null,null,null,true,'الهرم',30.04,31.23,null,null) as s \gset
select id as sid from requests where track_token=(:'s'::jsonb->>'token')::uuid \gset
select t.login(:'admin');
select record_payment(:'sid', 100, 'instapay');
select t.eq((refund_quote(:'sid','customer')->>'refund')::numeric, 100::numeric, 'زيارة واحدة قبل التحرك: العربون كله يرجع');
insert into visits (request_id, nurse_id, starts_at, ends_at, status) values (:'sid', '10000000-0000-0000-0000-000000000002', now()+interval '1 day', now()+interval '25 hours', 'on_the_way');
select t.eq((refund_quote(:'sid','customer')->>'refund')::numeric, 0::numeric, 'الممرض اتحرك: رسوم المشوار (100) بتتخصم');
select t.eq((refund_quote(:'sid','qareeb')->>'refund')::numeric, 100::numeric, 'لو رفيق هوم كير اللي لغت: الفلوس كلها ترجع حتى لو الممرض اتحرك');
select t.anon();
select t.throws(format('select public_cancel(%L, null)', (:'s'::jsonb->>'token')), 'اتحرك', 'العميل مايلغيش من اللينك بعد ما الممرض اتحرك');
-- public cancel from the tracking link, before anyone moves
select public_book('هالة','01077776666','الحاج سيد',80::smallint,'male','شارع الهرم',(select id from zones where name_ar='الجيزة'),1::smallint,now()+interval '3 day',false,null,null,null,null,null,true,'الهرم',30.04,31.23,null,null) as c \gset
select t.lives(format('select public_cancel(%L, %L)', (:'c'::jsonb->>'token'), 'غيرت رأيي'), 'العميل يلغي بنفسه من لينك المتابعة');
select t.eq((select status::text from requests where track_token=(:'c'::jsonb->>'token')::uuid), 'cancelled', 'الطلب اتلغى');
select t.eq((select count(*)::int from offers where request_id=(select id from requests where track_token=(:'c'::jsonb->>'token')::uuid) and status='sent'), 0, 'العروض المفتوحة اتقفلت بعد الإلغاء');
select t.throws(format('select public_cancel(%L, null)', gen_random_uuid()), 'مش موجود', 'لينك غلط مايلغيش حاجة');
-- top-up reminder: wound care x6 every 2 days, only the first week paid
select public_book('هالة','01077776666','الحاج سيد',80::smallint,'male','شارع الهرم',(select id from zones where name_ar='الجيزة'),3::smallint,now()+interval '1 day',false,null,null,null,null,null,true,'الهرم',30.04,31.23,null,(select id from packages where slug='wound-6')) as w \gset
select id as wid from requests where track_token=(:'w'::jsonb->>'token')::uuid \gset
select t.eq((select deposit_due = unit_price*4 from requests where id=:'wid'), true, 'جروح كل يومين: المقدم = 4 جلسات');
select t.login(:'admin');
select record_payment(:'wid', (select deposit_due from requests where id=:'wid'), 'instapay');
select id as woid from offers where request_id=:'wid' and status='sent' limit 1 \gset
select t.login((select profile_id from nurses where id=(select nurse_id from offers where id=:'woid')));
select respond_offer(:'woid', true);
select t.login(:'admin');
select confirm_move(:'woid');
select t.eq((select count(*)::int from visits where request_id=:'wid'), 6, 'اتعمل 6 جلسات');
select t.eq((select max(starts_at)::date - min(starts_at)::date from visits where request_id=:'wid'), 10, 'كل يومين: من أول جلسة لآخر جلسة 10 أيام');
update visits set status='completed' where request_id=:'wid' and session_no = 1;
select t.ok(not exists (select 1 from visit_events where request_id=:'wid' and type='package_topup'), 'بعد جلسة واحدة لسه مافيش تذكير بالباقي');
update visits set status='completed' where request_id=:'wid' and session_no = 2;
select t.ok(exists (select 1 from visit_events where request_id=:'wid' and type='package_topup'), 'لما يفضل جلستين مدفوعين بس: تذكير بالدفعة الجاية');
select t.eq((select note::numeric from visit_events where request_id=:'wid' and type='package_topup'), (select total - paid_amount from requests where id=:'wid'), 'التذكير بالمبلغ الصح (الباقي)');
