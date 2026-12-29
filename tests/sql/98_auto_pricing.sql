-- The final price without management: quick visits at booking, shifts from the patient's confirmed answers.
\set admin '''00000000-0000-0000-0000-00000000000d'''
update settings set value = 'false' where key = 'price_review_required';
create function pg_temp.book(ph text, kind service_kind, cat text default null, pkg smallint default null, promo text default null, src text default 'website') returns uuid language plpgsql as $$
declare tk uuid; begin
  perform t.anon();
  tk := (public_book('سلوى', ph, 'الحاج فتحي', 74::smallint, 'male', 'شارع مصدق', (select id from zones where name_ar = 'الجيزة'),
    coalesce((select service_id from packages where id = pkg), (select id from services s where s.kind = $2 and active and (cat is null or category::text = cat) order by id limit 1)),
    now() + interval '35 days', false, null, null, null, promo, null, true, 'الدقي', 30.04, 31.23, null, pkg) ->> 'token')::uuid;
  return tk; end $$;
create function pg_temp.answer(tk uuid, m text, kg int, cond text default '[]', ok text default 'true') returns void language sql as $$
  select public_case_save(tk, format('{"conditions":%s,"surgeries":false,"mobility":"%s","weight_kg":%s,"confirmed":%s}', cond, m, kg, ok)::jsonb) $$;
create function pg_temp.sent(tk uuid, ev text) returns int language sql as $$
  select count(*)::int from visit_events e join requests r on r.id = e.request_id where r.track_token = tk and e.type::text = ev $$;

-- a quick visit
select pg_temp.book('01044440001', 'quick') as q \gset
select t.eq(public_track(:'q') ->> 'price_confirmed', 'true', 'زيارة سريعة: السعر نهائي من ساعة الحجز');
select t.ok((select price_auto and total = estimate_total from requests where track_token = :'q'), 'السعر من الجدول والسيستم هو اللي حدده');
select t.eq((select (body ->> 'price_confirmed') || (body ->> 'price_auto') from net.sent where body ->> 'track_token' = :'q' and body ->> 'event' = 'request.created'), 'truetrue', 'رسالة الطلب فيها السعر النهائي');
select t.lives(format('select submit_payment(%L, 100, %L, %L)', :'q', 'instapay', '01011112222'), 'العميل يقدر يدفع على طول');

-- a shift waits for confirmed answers
select pg_temp.book('01044440002', 'shift_12') as s \gset
select total as base, nurse_amount as nbase from requests where track_token = :'s' \gset
select t.eq((public_track(:'s') ->> 'price_confirmed') || (public_track(:'s') ->> 'price_waits_case'), 'falsetrue', 'الشيفت مستني بيانات المريض');
select t.throws(format('select submit_payment(%L, 100, %L)', :'s', 'instapay'), 'السعر', 'مفيش دفع قبل السعر');
select pg_temp.answer(:'s', 'bed', 95, '["dementia"]', 'false');
select t.eq(public_track(:'s') ->> 'price_confirmed', 'false', 'من غير تأكيد إن البيانات صح مفيش سعر');
select pg_temp.answer(:'s', 'bed', 95, '["dementia"]');
select t.eq((select total from requests where track_token = :'s'), ceil(:base * 1.35), 'ملازم السرير 15 + وزن 10 + خرف 10 = 35%');
select t.eq((select nurse_amount from requests where track_token = :'s'), round(:nbase * 1.35, 2), 'أجر الممرض زاد بنفس النسبة');
select t.ok((select subtotal = nurse_amount + partner_amount + company_amount and total = subtotal and deposit_due = total from requests where track_token = :'s'), 'الأجزاء مجموعها السعر، والشيفت كله مقدم');
select t.eq(public_track(:'s') -> 'case_extras', '[{"k":"bed","p":15},{"k":"heavy","p":10},{"k":"dementia","p":10}]'::jsonb, 'العميل يشوف الزيادات سببها إيه');
select t.eq(pg_temp.sent(:'s', 'price_set'), 1, 'رسالة السعر اتبعتت مرة');
select pg_temp.answer(:'s', 'bed', 95, '["dementia"]');
select t.eq(pg_temp.sent(:'s', 'price_set'), 1, 'حفظ من غير تغيير: مفيش رسالة تانية');

-- answers that lower the price after seeing it are for management
select pg_temp.answer(:'s', 'walks', 60);
select t.eq((select total from requests where track_token = :'s'), ceil(:base * 1.35), 'تعديل بيقلل السعر: السعر مايتغيرش لوحده');
select t.eq(pg_temp.sent(:'s', 'case_changed'), 1, 'والإدارة يوصلها تنبيه');
select pg_temp.answer(:'s', 'walks', 60);
select t.eq(pg_temp.sent(:'s', 'case_changed'), 1, 'نفس التعديل مايتبعتش مرتين');

-- answers that raise it change it until money is on its way
select pg_temp.book('01044440003', 'shift_12') as u \gset
select pg_temp.answer(:'u', 'walks', 120);
select t.eq((select total from requests where track_token = :'u'), :base::numeric, 'بيمشي لوحده: الوزن مابيزودش');
select pg_temp.answer(:'u', 'bed', 70);
select t.eq((select total from requests where track_token = :'u'), ceil(:base * 1.15), 'تعديل بيزود السعر قبل الدفع: السعر الجديد');
select t.eq(pg_temp.sent(:'u', 'price_set'), 2, 'والعميل يوصله السعر الجديد');
select submit_payment(:'u', 100, 'instapay', '01011112222');
select pg_temp.answer(:'u', 'bed', 130);
select t.eq((select total from requests where track_token = :'u'), ceil(:base * 1.15), 'بعد التحويل السعر ثابت');
select t.eq(pg_temp.sent(:'u', 'case_changed'), 1, 'والإدارة تعرف إن الحالة اتغيرت');

-- management's price is never touched
select pg_temp.book('01044440004', 'shift_12') as m \gset
select id as mid from requests where track_token = :'m' \gset
select t.login(:admin); select set_request_price(:'mid', :base * 2); select t.anon();
select pg_temp.answer(:'m', 'bed', 120);
select t.eq((select total from requests where id = :'mid'), (:base * 2)::numeric, 'سعر الإدارة مابيتغيرش');
-- a discount from management starts from the price with its extras
select id as uid from requests where track_token = :'u' \gset
select t.login(:admin); select apply_discount(:'uid', 50); select t.anon();
select t.eq((select total from requests where id = :'uid'), round(:base * 1.15, 2) - 50, 'خصم الإدارة من السعر بالزيادات');

-- intensive care already covers a patient in bed
select pg_temp.book('01044440005', 'shift_12', 'specialist') as i \gset
select t.eq((public_track(:'i') ->> 'price_confirmed') || (public_case(:'i') ->> 'prices'), 'truefalse', 'الرعاية المركزة: سعرها ثابت');

-- packages and promo codes
select p.id as pk from packages p join services s on s.id = p.service_id where s.kind = 'shift_12' and s.category <> 'specialist' and p.active order by p.id limit 1 \gset
select pg_temp.book('01044440006', 'shift_12', null, :pk::smallint) as p \gset
select total as pbase from requests where track_token = :'p' \gset
select pg_temp.answer(:'p', 'wheelchair', 70);
select t.eq((select total from requests where track_token = :'p'), ceil(:pbase * 1.10), 'الباقة كلها بتزيد بنفس النسبة');
select t.ok((select unit_price = round(total / sessions, 2) and deposit_due <= total and deposit_due = least(total, round(unit_price * least(sessions, ceil(7.0 / every_days)))) from requests where track_token = :'p'), 'سعر الجلسة وأول أسبوع على السعر الجديد');
select id as pid from requests where track_token = :'p' \gset
select t.login(:admin); select renew_package(:'pid') as nid \gset
select t.anon();
select t.eq((select total from requests where id = :'nid'), ceil(:pbase * 1.10), 'تجديد الباقة بنفس السعر');
insert into promo_codes (code, kind, value) values ('AUTO10', 'percent', 10);
select pg_temp.book('01044440007', 'shift_12', null, null, 'AUTO10') as c \gset
select pg_temp.answer(:'c', 'wheelchair', 70);
select t.eq((select total from requests where track_token = :'c'), ceil(round(:base * 0.9 * 1.10, 2)), 'كود الخصم بيفضل محسوب');
select t.ok((select company_amount >= 0 and subtotal = nurse_amount + partner_amount + company_amount from requests where track_token = :'c'), 'ونصيب الشركة مش بالسالب');

-- the table is management's
select t.login(:admin); set role authenticated;
select t.lives($$update settings set value = '{"bed": 30, "heavy": "abc", "heavy_kg": 80}' where key = 'case_pricing'$$, 'الإدارة تغيّر الزيادات');
reset role; select t.anon();
select pg_temp.book('01044440008', 'shift_12') as z \gset
select pg_temp.answer(:'z', 'bed', 95);
select t.eq((select total from requests where track_token = :'z'), ceil(:base * 1.30), 'الطلب الجديد بالزيادة الجديدة، والرقم الغلط بصفر');
set role anon;
select t.throws(format('select auto_price(%L)', :'uid'), 'permission', 'زائر مايشغلش التسعير بنفسه');
reset role;
update settings set value = 'true' where key = 'price_review_required';
