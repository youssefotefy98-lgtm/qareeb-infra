-- One visit, start to finish: booking -> offers -> deposit -> admin confirm -> visit -> balance -> nurse payout.
\set admin '00000000-0000-0000-0000-00000000000d'
\set mona '00000000-0000-0000-0000-0000000000b1'
select t.anon();
select public_book('أم أحمد','01011112222','حاجة فاطمة',70::smallint,'female','شارع التحرير',(select id from zones where name_ar='القاهرة'),3::smallint,now()+interval '1 day',false,null,null,null,null,null,true,'الدقي',30.05,31.24,null,null) as b \gset
select (:'b'::jsonb->>'token') as tok \gset
select id as rid from requests where track_token = :'tok' \gset
select t.eq((select total from requests where id=:'rid'), 450.00, 'سعر غيار الجروح في القاهرة 450');
select t.eq((select deposit_due from requests where id=:'rid'), 100.00, 'العربون الافتراضي 100');
select t.eq((select payment_status from requests where id=:'rid'), 'unpaid', 'الطلب يبدأ مش مدفوع');
select t.eq((select count(*)::int from offers where request_id=:'rid' and status='sent'), 2, 'العرض راح لأخصائيين التمريض الاتنين بس');
select t.ok(not exists (select 1 from offers o join nurses n on n.id=o.nurse_id where o.request_id=:'rid' and n.category<>'specialist'), 'ممرض أو مساعد ماوصلهمش عرض جروح');
select t.ok(exists (select 1 from net.sent where body->>'event'='request.created'), 'الإدارة اتبلغت بالطلب الجديد (n8n 01)');
select t.ok((select c.full_name from requests r join customers c on c.id=r.customer_id where r.id=:'rid') = 'أم أحمد', 'اسم العميل اتحفظ مع الرقم');
-- booking without accepting the terms
select t.throws($$select public_book('س','01011113333','م',50::smallint,'male','عنوان',(select id from zones where name_ar='القاهرة'),3::smallint,now()+interval '1 day',false,null,null,null,null,null,false,'الدقي',null,null,null,null)$$, 'شروط|terms|موافق', 'مفيش حجز من غير الموافقة على الشروط');
-- case-based price: the booking is an estimate until management sets the final price
select t.eq((select price_confirmed_at is null from requests where id=:'rid'), true, 'حجز الموقع: السعر مبدئي لحد ما الإدارة تراجع');
select t.eq(((public_track(:'tok'))->>'price_confirmed')::boolean, false, 'صفحة التتبع بتقول السعر لسه بيتراجع');
select t.throws(format('select submit_payment(%L, 100, %L, %L)', :'tok', 'instapay', 'ref0'), 'بنراجع', 'مفيش تحويل قبل السعر النهائي');
select t.ok(exists (select 1 from net.sent where body->>'event'='request.created' and (body->>'price_confirmed')::boolean = false), 'الإدارة اتبلغت إن السعر محتاج مراجعة');
select t.login('00000000-0000-0000-0000-00000000000d');
select t.lives(format('select set_request_price(%L, 450, %L)', :'rid', 'غيار عادي'), 'الإدارة تحدد السعر النهائي');
select t.ok(exists (select 1 from visit_events where request_id=:'rid' and type='price_set'), 'العميل اتبعتله السعر النهائي');
select t.anon();
-- customer payment
select t.throws(format('select submit_payment(%L, 100, %L)', :'tok', 'instapay'), 'إيصال|رقم|reference|receipt', 'دفع من غير إيصال أو رقم عملية مرفوض');
select t.throws(format('select submit_payment(%L, 5000, %L, %L)', :'tok', 'instapay', 'ref1'), 'أكبر|المتبقي|اكتر|more', 'مبلغ أكبر من الحساب مرفوض');
select t.lives(format('select submit_payment(%L, 100, %L, %L)', :'tok', 'instapay', 'ref 778899'), 'العميل يبعت العربون برقم عملية');
select t.ok(exists (select 1 from visit_events where request_id=:'rid' and type='payment_submitted'), 'الإدارة اتبلغت بالإيصال');
select t.eq((select paid_amount from requests where id=:'rid'), 0.00, 'الفلوس ماتتحسبش قبل ما الإدارة تأكد');
-- nurse accepts, admin cannot confirm before the money is confirmed
select id as oid from offers where request_id=:'rid' and nurse_id='10000000-0000-0000-0000-000000000001' \gset
select t.login(:'mona');
select t.lives(format('select respond_offer(%L, true)', :'oid'), 'منى توافق على العرض');
select t.login(:'admin');
select t.throws(format('select confirm_move(%L)', :'oid'), 'عربون|دفع|deposit', 'التأكيد ممنوع قبل وصول العربون');
select id as pid from payments where request_id=:'rid' \gset
select t.throws(format('select review_payment(%L, false)', :'pid'), 'سبب|note', 'رفض الإيصال لازم سبب');
select t.lives(format('select review_payment(%L, true)', :'pid'), 'الإدارة تأكد العربون');
select t.eq((select payment_status from requests where id=:'rid'), 'deposit_paid', 'الحالة بقت: عربون مدفوع');
select t.eq((select paid_amount from requests where id=:'rid'), 100.00, 'المدفوع 100');
select t.ok(confirm_move(:'oid') is not null, 'الإدارة تأكد الزيارة بعد العربون');
select t.eq((select status::text from requests where id=:'rid'), 'confirmed', 'الطلب اتأكد');
select t.eq((select count(*)::int from offers where request_id=:'rid' and status in ('withdrawn','expired','declined')), 1, 'العرض اتسحب من سارة');
select id as vid from visits where request_id=:'rid' \gset
select t.eq((select nurse_id from visits where id=:'vid'), '10000000-0000-0000-0000-000000000001'::uuid, 'الزيارة اتسجلت لمنى');
-- another nurse cannot see this visit
select t.login('00000000-0000-0000-0000-0000000000b4');
select t.eq((select count(*)::int from my_visits(true) where visit_id=:'vid'), 0, 'سارة ماتشوفش زيارة منى');
-- nurse steps and cash
select t.login(:'mona');
select t.eq((select count(*)::int from my_visits(true) where visit_id=:'vid'), 1, 'منى شايفة زيارتها');
select t.lives(format('select nurse_step(%L, %L, 30.05, 31.24, null)', :'vid', 'on_the_way'), 'منى: في الطريق');
select t.lives(format('select nurse_step(%L, %L, 30.0501, 31.2401, null)', :'vid', 'arrived'), 'منى: وصلت (جوه حدود المكان)');
update visits set status='started' where id=:'vid';
select t.throws(format('select nurse_record_cash(%L, 99999)', :'vid'), 'أكبر|المتبقي|اكتر|more', 'الممرضة ماتسجلش كاش أكبر من الباقي');
select t.lives(format('select nurse_record_cash(%L, 350)', :'vid'), 'منى تسجل إنها استلمت الباقي كاش 350');
select t.login(:'admin');
select t.lives(format('select complete_visit(%L)', :'vid'), 'الإدارة تقفل الزيارة');
select t.eq((select payment_status from requests where id=:'rid'), 'paid', 'الطلب اتدفع بالكامل بعد الكاش');
select t.eq((select paid_amount from requests where id=:'rid'), 450.00, 'المدفوع 450 = الإجمالي');
select t.eq(((public_track(:'tok'))->'payment'->>'paid')::numeric, 450::numeric, 'صفحة التتبع بتقول اتدفع 450');
-- payout: nurse share minus the cash she holds
select generate_payouts(current_date + 1);
select t.ok(exists (select 1 from payouts where nurse_id='10000000-0000-0000-0000-000000000001'), 'اتعمل مستحق لمنى');
select t.eq((select deductions from payouts where nurse_id='10000000-0000-0000-0000-000000000001' order by period_start desc limit 1), 350.00, 'الكاش اللي مع منى اتخصم من مستحقها');
select t.eq((select gross - deductions = net from payouts where nurse_id='10000000-0000-0000-0000-000000000001' order by period_start desc limit 1), true, 'الصافي = الإجمالي - الخصم');
-- a 12-hour shift asks for the full amount up front
select t.anon();
select public_book('أم أحمد','01011112222','حاجة فاطمة',70::smallint,'female','شارع التحرير',(select id from zones where name_ar='القاهرة'),8::smallint,now()+interval '2 day',false,null,null,null,null,null,true,'الدقي',30.05,31.24,null,null) as b2 \gset
select t.eq((select deposit_due = total from requests where track_token=(:'b2'::jsonb->>'token')::uuid), true, 'الشيفت مقدمه = الحساب كله');
select t.eq((select count(*)::int from customers where phone='01011112222'), 1, 'نفس العميل ماتكررش لما حجز تاني');
-- waive deposit
select t.login(:'admin');
select id as rid2 from requests where track_token=(:'b2'::jsonb->>'token')::uuid \gset
select t.throws(format('select waive_deposit(%L, null)', :'rid2'), 'سبب|note', 'إعفاء العربون لازم سبب');
select t.lives(format('select waive_deposit(%L, %L)', :'rid2', 'عميل قديم'), 'الإدارة تعفي من العربون بسبب');
select t.eq((select payment_status from requests where id=:'rid2'), 'waived', 'الحالة: معفي');
-- anonymous visitor cannot use admin functions
select t.anon();
select t.throws(format('select record_payment(%L, 10, %L)', :'rid2', 'cash'), 'management|مسموح|permission|إدارة', 'زائر من غير حساب مايقدرش يسجل دفع');
select t.throws(format('select confirm_move(%L)', :'oid'), 'management|مسموح|permission|إدارة', 'زائر مايقدرش يأكد زيارة');
