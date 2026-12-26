-- Card payments: off = as before; on = the same amounts paid by card, cash still possible. And what the nurse can see of the client's money.
\set admin '00000000-0000-0000-0000-00000000000d'
\set mona '00000000-0000-0000-0000-0000000000b1'
create function t.book(p_phone text, p_service int, p_day int) returns uuid language sql as $$
  select (public_book('أسرة الفيزا', p_phone, 'مريض الفيزا', 70::smallint, 'female', 'شارع التحرير', (select id from zones where name_ar='القاهرة'), p_service::smallint,
    now() + make_interval(days => p_day), false, null, null, null, null, null, true, 'الدقي', 30.05, 31.24, null, null)->>'token')::uuid $$;

-- ---------- cards off ----------
select t.anon();
select t.book('01055550001', 3, 20) as tok \gset
select id as rid from requests where track_token = :'tok' \gset
select t.throws(format('select start_card_payment(%L)', :'tok'), 'مش متاح', 'الفيزا مقفولة: مفيش دفع بالكارت');
select t.eq((select deposit_due from requests where id = :'rid'), 100.00, 'الفيزا مقفولة: 100 قبل الزيارة زي دلوقتي');
select t.eq((public_contact()->>'card')::boolean, false, 'الموقع عارف إن الفيزا مقفولة');
select t.eq((public_contact()->>'trip_fee')::int, 100, 'رسوم المشوار ظاهرة للعميل');
select t.login(:'admin');
insert into settings (key, value) values ('deposit_by_service', '{"3": 150}') on conflict (key) do update set value = excluded.value;
select t.eq(deposit_for(3::smallint, 450, 1::smallint, 1::smallint, 450), 150::numeric, 'دفعة مختلفة لخدمة معينة');
update settings set value = '{}' where key = 'deposit_by_service';

-- ---------- what the nurse receives ----------
select t.ok(not exists (select 1 from information_schema.columns where table_name = 'services' and column_name ~ 'deposit'), 'جدول الخدمات مافيهوش مبلغ العميل');
select t.ok((select pg_get_function_result('my_visits(boolean)'::regprocedure)) !~ 'left|total|paid|deposit|price', 'زيارات الممرض مافيهاش حساب العميل');
select t.ok(to_regprocedure('my_visits_base(boolean)') is null, 'النسخة القديمة اللي فيها حساب العميل اتشالت');
select t.login(:'mona');
set role authenticated;
select t.eq((select count(*)::int from requests), 0, 'الممرضة ماتقراش الطلبات بأسعارها');
select t.eq((select count(*)::int from card_ops), 0, 'الممرضة ماتشوفش عمليات الفيزا');
select t.eq((select count(*)::int from settings where key in ('trip_fee','deposit_by_service','deposit_default')), 0, 'الممرضة ماتقراش إعدادات الدفع');
reset role;

-- ---------- cards on ----------
update settings set value = 'true' where key = 'card_on';
select t.anon();
select t.book('01055550002', 3, 21) as tok \gset
select id as rid from requests where track_token = :'tok' \gset
select t.eq((select deposit_due from requests where id = :'rid'), 100.00, 'الفيزا شغالة: 100 قبل الزيارة السريعة والباقي بعدها');
select t.eq(deposit_for(8::smallint, 900, 1::smallint, 1::smallint, 900), 900::numeric, 'الشيفت كامل مقدماً');
select t.eq(deposit_for(3::smallint, 3000, 10::smallint, 1::smallint, 300), 2100::numeric, 'الباقة لسه أسبوع بأسبوع');
select t.throws(format('select start_card_payment(%L)', :'tok'), 'بنراجع', 'مفيش دفع قبل السعر النهائي');
select t.login(:'admin');
select t.lives(format('select set_request_price(%L, 450, null)', :'rid'), 'الإدارة تحدد السعر');
select t.anon();
select t.eq((public_track(:'tok')->'payment'->>'card')::boolean, true, 'لينك المتابعة بيعرض الدفع بالفيزا');
select t.ok(public_track(:'tok')->'payment'->>'instapay' is null, 'بيانات التحويل مش بتتبعت والفيزا شغالة');
select t.throws(format('select submit_payment(%L, 100, %L, %L)', :'tok', 'instapay', 'x1'), 'فيزا', 'مفيش تحويلات والفيزا شغالة');
select t.throws(format('select start_card_payment(%L, 9999)', :'tok'), 'لحد', 'مبلغ أكبر من الحساب مرفوض');
select t.throws(format('select start_card_payment(%L, 0)', :'tok'), 'لحد', 'صفر مرفوض');
select t.eq((start_card_payment(:'tok')->>'amount')::numeric, 100::numeric, 'المطلوب الأول دفعة التأكيد');
select start_card_payment(:'tok', 450) as o \gset
select (:'o'::jsonb->>'id') as op \gset
select t.eq((:'o'::jsonb->>'amount')::numeric, 450::numeric, 'يقدر يدفع الحساب كله لو حب');
select t.eq((select count(*)::int from jsonb_object_keys(:'o'::jsonb)), 3, 'اللي بيخرج لشركة الدفع رقم ومبلغ بس');
select t.eq(finish_card_payment(:'op', false, null, null, 'Declined'), 'failed', 'كارت مرفوض');
select t.eq((select paid_amount from requests where id = :'rid'), 0.00, 'الكارت المرفوض مابيتحسبش');
select t.throws(format('select finish_card_payment(%L, true, %L, 1)', :'op', 'TST0'), 'does not match', 'مبلغ مختلف عن المطلوب مابيتسجلش');
select t.eq(finish_card_payment(:'op', true, 'TST1', 450), 'done', 'نفس الصفحة نجحت بعد الرفض');
select t.eq(finish_card_payment(:'op', true, 'TST1', 450), 'done', 'نفس الرد مرتين');
select t.eq((select count(*)::int from payments where request_id = :'rid'), 1, 'الدفعة اتسجلت مرة واحدة');
select t.eq((select payment_status from requests where id = :'rid'), 'paid', 'الطلب متدفع');
select t.throws(format('select start_card_payment(%L)', :'tok'), 'بالكامل', 'مفيش دفع تاني بعد الحساب ما خلص');
select t.eq(finish_card_payment(:'op', true, 'TST2', 450), 'done', 'خصم مكرر من شركة الدفع بيتسجل');
select t.eq((select paid_amount from requests where id = :'rid'), 900.00, 'الزيادة ظاهرة للإدارة عشان ترجع');
-- the nurse accepts and is confirmed
select t.login(:'admin');
select id as oid from offers where request_id = :'rid' and nurse_id = '10000000-0000-0000-0000-000000000001' \gset
select t.login(:'mona');
select t.lives(format('select respond_offer(%L, true)', :'oid'), 'منى توافق');
select t.login(:'admin');
select t.lives(format('select confirm_move(%L)', :'oid'), 'التأكيد بعد الفيزا');
select id as vid from visits where request_id = :'rid' \gset
select t.login(:'mona');
select t.throws(format('select start_card_refund(%L, 10)', :'rid'), 'management', 'الممرضة ماترجعش فلوس');
-- refunds
select t.login(:'admin');
select t.throws(format('select start_card_refund(%L, 451)', :'rid'), 'المرة الواحدة', 'أكتر من الدفعة الواحدة مرفوض');
select start_card_refund(:'rid', 450) as o \gset
select (:'o'::jsonb->>'id') as op \gset
select t.ok((:'o'::jsonb->>'charge_ref') in ('TST1','TST2'), 'الاسترداد على العملية الأصلية');
select t.throws(format('select start_card_refund(%L, 10)', :'rid'), 'لسه بيتراجع', 'مفيش استرداد تاني قبل رد الأول');
select t.eq(finish_card_refund(:'op', true, 'RF1'), 'done', 'شركة الدفع رجعت المبلغ');
select t.eq(finish_card_refund(:'op', true, 'RF1'), 'done', 'نفس الرد مرتين');
select t.eq((select paid_amount - coalesce(refunded_amount, 0) from requests where id = :'rid') in (450.00, 0.00), true, 'الاسترداد اتحسب مرة واحدة');
select t.eq((select sum(amount) from payments where request_id = :'rid' and kind = 'refund'), 450.00, 'سطر استرداد واحد');
select start_card_refund(:'rid', 100) as o \gset
select t.eq(finish_card_refund((:'o'::jsonb->>'id')::uuid, false, null, 'no balance'), 'failed', 'استرداد مرفوض');
select t.eq((select sum(amount) from payments where request_id = :'rid' and kind = 'refund'), 450.00, 'المرفوض مابيتسجلش');
-- only the server records card results
set role authenticated;
select t.throws(format('select finish_card_payment(%L, true, %L, 450)', :'op', 'HACK'), 'permission', 'حتى الإدارة ماتسجلش نتيجة فيزا بإيدها');
reset role;
set role anon;
select t.throws(format('select start_card_payment(%L)', :'tok'), 'permission', 'زائر مايبدأش دفع غير من السيرفر');
select t.eq((select count(*)::int from card_ops), 0, 'زائر مايقراش عمليات الفيزا');
reset role;
-- a message for every payment event while cards are on (read by the n8n test)
select t.anon();
select t.book('01055550004', 3, 23) as tok2 \gset
select t.login(:'admin');
select set_request_price((select id from requests where track_token = :'tok2'), 450, null);
select t.anon();
select t.book('01055550003', 3, 22) as tok \gset
select id as rid from requests where track_token = :'tok' \gset
select t.login(:'admin');
select set_request_price(:'rid', 450, null);
select t.lives(format('select finish_card_payment((start_card_payment(%L, 450)->>%L)::uuid, true, %L, 450)', :'tok', 'id', 'TST3'), 'دفعة تانية');
select t.throws(format('select finish_card_payment((start_card_payment(%L, 1)->>%L)::uuid, true, %L, 1)', :'tok2', 'id', 'TST3'), 'card_ops_ref', 'رقم عملية طلب تاني مابيتقبلش');
-- part by card, the rest in cash to the nurse
select id as rid2 from requests where track_token = :'tok2' \gset
select t.lives(format('select finish_card_payment((start_card_payment(%L)->>%L)::uuid, true, %L, 100)', :'tok2', 'id', 'TST4'), 'دفعة التأكيد بالفيزا');
select id as oid2 from offers where request_id = :'rid2' and nurse_id = '10000000-0000-0000-0000-000000000001' \gset
select t.login(:'mona');
select respond_offer(:'oid2', true);
select t.login(:'admin');
select t.lives(format('select confirm_move(%L)', :'oid2'), 'التأكيد بعد دفعة التأكيد بس');
update visits set status = 'started' where request_id = :'rid2';
select t.eq((start_card_payment(:'tok2')->>'amount')::numeric, 350::numeric, 'بعدها المطلوب بالفيزا هو الباقي');
select t.login(:'mona');
select t.lives(format('select nurse_record_cash((select id from visits where request_id = %L), 350)', :'rid2'), 'والكاش متاح للي محتاجه والفيزا شغالة');
select t.eq((select payment_status from requests where id = :'rid2'), 'paid', 'فيزا + كاش = متدفع');
select t.anon();
select t.lives(format('select public_cancel(%L, null)', :'tok'), 'العميل يلغي بعد ما دفع بالفيزا');
select t.eq((select refund_due from requests where id = :'rid'), 450.00, 'قبل ما الممرض يتحرك: كل المدفوع يرجع');
update settings set value = 'false' where key = 'card_on';
