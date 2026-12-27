-- The December review: one nurse for two patients, expired licences, a nurse who backs out,
-- visits that disappear, late transfers, nurse pay, empty readings
\set admin '00000000-0000-0000-0000-00000000000d'
\set karim '00000000-0000-0000-0000-0000000000b2'
\set kn '10000000-0000-0000-0000-000000000002'
\set sn '10000000-0000-0000-0000-000000000004'
\set mn '10000000-0000-0000-0000-000000000001'
\set hoda '00000000-0000-0000-0000-0000000000b3'
\set hn '10000000-0000-0000-0000-000000000003'

create or replace function pg_temp.book(ph text, svc int, at timestamptz, pkg text default null) returns uuid language plpgsql as $$
declare b jsonb; r uuid;
begin
  perform t.anon();
  b := public_book('عميل ' || ph, ph, 'مريض ' || ph, 60::smallint, 'male', 'شارع الهرم', (select id from zones where name_ar = 'الجيزة'), svc::smallint, at, false,
                   null, null, null, null, null, true, 'الهرم', 30.04, 31.23, null, (select id from packages where slug = pkg));
  perform t.login('00000000-0000-0000-0000-00000000000d');
  select id into r from requests where track_token = (b ->> 'token')::uuid;
  update requests set payment_status = 'waived' where id = r;
  return r;
end $$;
create or replace function pg_temp.accept(r uuid, n uuid) returns uuid language plpgsql as $$
declare o uuid;
begin
  perform t.login('00000000-0000-0000-0000-00000000000d');
  o := send_offer(r, n);
  perform t.login((select profile_id from nurses where id = n));
  perform respond_offer(o, true);
  perform t.login('00000000-0000-0000-0000-00000000000d');
  return o;
end $$;
create or replace function pg_temp.in_queue(k text, r uuid) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(admin_queue() -> 'items') x where x ->> 'kind' = k and r::text in (x ->> 'request_id', x ->> 'ref'))
$$;
-- far from everything the earlier files booked for these nurses
select date_trunc('day', now()) + interval '45 days 10 hours' as d \gset

-- 1. one nurse, two patients
select pg_temp.book('01088800001', 1, :'d') a \gset
select pg_temp.book('01088800002', 1, :'d') b \gset
select pg_temp.book('01088800003', 1, :'d'::timestamptz + interval '1 day') c \gset
select pg_temp.accept(:'a', :'kn') oa \gset
select send_offer(:'b', :'kn') ob \gset
select t.login(:'karim');
select t.throws(format('select respond_offer(%L, true)', :'ob'), 'متعارض', 'الممرض مايوافقش على طلبين في نفس الميعاد');
select t.login(:'admin');
update offers set status = 'accepted' where id = :'ob'; update requests set status = 'nurse_accepted' where id = :'b';
select confirm_move(:'oa') va \gset
select t.throws(format('select confirm_move(%L)', :'ob'), 'مش ممكن تأكد عليه', 'الإدارة ماتأكدش ممرض على مريضين في نفس الوقت');
select t.throws(format('select confirm_move(%L)', :'oa'), 'not accepted', 'التأكيد مرتين مايعملش زيارتين');
select t.lives(format('select confirm_move(pg_temp.accept(%L, %L))', :'c', :'kn'), 'نفس الممرض في يوم تاني عادي');
-- a later session of a package counts too, not only the first
select pg_temp.book('01088800004', 10, :'d'::timestamptz - interval '3 days', 'aide-visits-month') p \gset
select pg_temp.book('01088800005', 10, :'d') q \gset
select confirm_move(pg_temp.accept(:'q', :'hn')) vq \gset
select t.ok(nurse_clash(:'hn', :'p') is not null, 'الجلسة الرابعة في الباقة متعارضة: بتبان');

-- 2. a nurse who accepted says sorry
select t.eq((select status::text from requests where id = :'b'), 'nurse_accepted', 'الطلب التاني لسه على الممرض');
select t.login(:'karim');
select respond_offer(:'ob', false, 'other');
select t.login(:'admin');
select t.eq((select status::text from requests where id = :'b'), 'new', 'بعد الاعتذار الطلب بيرجع يدوّر على ممرض');
select t.ok(exists (select 1 from visit_events where request_id = :'b' and type = 'nurse_declined'), 'والإدارة بيوصلها الاعتذار');
select t.lives(format('select pg_temp.accept(%L, %L)', :'b', :'sn'), 'وممرض تاني يقدر ياخده');
select t.login(:'karim');
select t.throws(format('select respond_offer(%L, false, %L)', :'oa', 'other'), 'اتأكد عليك', 'بعد التأكيد الاعتذار من الزيارة نفسها');
select t.login(:'admin');

-- 3. expired licence
select pg_temp.book('01088800006', 1, :'d'::timestamptz + interval '3 days') e \gset
select license_expires_on old_exp from nurses where id = :'kn' \gset
update nurses set license_expires_on = current_date + 20 where id = :'kn';
select t.ok(nurse_can_take(:'kn', 1::smallint), 'ترخيص لسه ساري: شغال');
select t.throws(format('select send_offer(%L, %L)', :'e', :'kn'), 'منتهي في ميعاد الزيارة', 'ترخيص هينتهي قبل الزيارة: العرض مايتبعتش');
select t.ok(pg_temp.in_queue('license', :'kn'), 'ترخيص قرب ينتهي بيظهر للإدارة');
update nurses set license_expires_on = current_date - 1 where id = :'kn';
select t.ok(not nurse_can_take(:'kn', 1::smallint), 'ترخيص منتهي: مايبدّلش على زيارة');
select t.ok(not exists (select 1 from suggest_nurses_internal(:'e', 50) s where s.nurse_id = :'kn'), 'ومايظهرش في المرشحين');
select t.login(:'karim');
insert into nurse_documents (nurse_id, kind, file_path) select :'kn', k, :'karim' || '/x-' || k from unnest(array['national_id', 'syndicate_card', 'criminal_record', 'license', 'qualification']) k;
select t.throws('select submit_my_docs(''123'', current_date - 5)', 'منتهي', 'مايجددش بتاريخ قديم');
select submit_my_docs('123', current_date + 400);
select t.login(:'admin');
select t.eq((select docs_status || ' ' || license_expires_on from nurses where id = :'kn'), 'pending ' || (current_date + 400), 'الممرض جدد من التطبيق ومستني المراجعة');
select review_nurse_docs(:'kn', true);
select t.login(:'karim');
select submit_my_docs('999', current_date + 900);
select t.login(:'admin');
select t.eq((select docs_status || ' ' || license_number from nurses where id = :'kn'), 'approved 123', 'ورق متراجع وترخيصه بعيد: مايتغيرش من غير مراجعة');

-- 4. visits stay on the list
select pg_temp.book('01088800007', 1, :'d'::timestamptz + interval '4 days') f \gset
select confirm_move(pg_temp.accept(:'f', :'kn')) vf \gset
select pg_temp.book('01088800008', 1, :'d'::timestamptz + interval '5 days') g \gset
select confirm_move(pg_temp.accept(:'g', :'kn')) vg \gset
update visits set starts_at = now() - interval '3 days', ends_at = now() - interval '3 days' + interval '1 hour' where id in (:'vf', :'vg');
update visits set status = 'started' where id = :'vg';
insert into visit_events (visit_id, request_id, type, at) values (:'vg', :'g', 'emergency', now() - interval '2 days');
select t.ok(pg_temp.in_queue('not_moving', :'f'), 'زيارة من 3 أيام ماحدش اتحرك لها: لسه ظاهرة');
select t.ok(pg_temp.in_queue('not_closed', :'g'), 'زيارة بدأت وماتقفلتش: ظاهرة');
select t.ok(pg_temp.in_queue('emergency', :'g'), 'طوارئ من يومين والزيارة مفتوحة: لسه ظاهرة');
select t.throws(format('select mark_visit_missed(%L)', :'vf'), 'الغي الطلب', 'طلب بزيارة واحدة ماحصلتش: يتلغي عشان الفلوس');
select complete_visit(:'vg');
select t.ok(not pg_temp.in_queue('not_closed', :'g') and not pg_temp.in_queue('emergency', :'g'), 'لما الإدارة تقفلها بتختفي');
select confirm_move(pg_temp.accept(:'p', :'mn')) vp \gset
update visits set starts_at = now() - interval '2 days', ends_at = now() - interval '2 days' + interval '1 hour' where id = :'vp';
select mark_visit_missed(:'vp');
select t.eq((select status::text from visits where id = :'vp'), 'no_show', 'جلسة من باقة ماحصلتش: اتسجلت');
select t.ok(not pg_temp.in_queue('not_moving', :'p') and (select status from requests where id = :'p') <> 'completed', 'وباقي الباقة مكمّل');
select t.login(:'karim');
select t.throws(format('select mark_visit_missed(%L)', :'vf'), 'Only management', 'الممرض مايقدرش يعملها');

-- 5. a transfer confirmed after the cancellation
select t.login(:'admin');
select pg_temp.book('01088800009', 1, :'d'::timestamptz + interval '6 days') h \gset
update requests set payment_status = 'unpaid' where id = :'h';
select set_request_price(:'h', (select total from requests where id = :'h'), null);
select track_token htok from requests where id = :'h' \gset
reset role;
select submit_payment(:'htok', 100, 'instapay', 'REF1', null, 'customer');
select t.anon();
select public_cancel(:'htok', 'غيرت رأيي') is not null;
select t.login(:'admin');
select t.eq((select coalesce(refund_due, 0) from requests where id = :'h'), 0::numeric, 'قبل تأكيد التحويل: مفيش استرداد');
select review_payment((select id from payments where request_id = :'h'), true);
select t.eq((select refund_due from requests where id = :'h'), 100::numeric, 'بعد تأكيده: 100 لازم ترجع');
select t.ok(pg_temp.in_queue('refund', :'h'), 'وظاهرة في قايمة الشغل');
select t.eq((select count(*)::int from visit_events where request_id = :'h' and type = 'refund_due'), 1, 'والعميل بيتبلغ مرة واحدة');
-- the nurse was on the way: the trip fee is kept, the rest goes back
select pg_temp.book('01088800010', 1, :'d'::timestamptz + interval '7 days') i \gset
select confirm_move(pg_temp.accept(:'i', :'kn')) vi \gset
update visits set status = 'on_the_way' where id = :'vi';
select cancel_request(:'i', 'customer', 'x');
select cancel_owes owes from requests where id = :'i' \gset
select t.ok(:'owes'::numeric > 0, 'رسوم المشوار متسجلة على العميل');
select record_payment(:'i', :'owes'::numeric + 50, 'instapay');
select t.eq((select refund_due from requests where id = :'i'), 50::numeric, 'بيرجعله اللي زاد عن رسوم المشوار بس');

-- 6. nurse pay
reset role;
delete from payouts where nurse_id in (:'kn', :'hn');
update visits set status = 'cancelled' where nurse_id in (:'kn', :'hn');
update payments set collected_by_nurse = null where collected_by_nurse in (:'kn', :'hn');
select t.login(:'admin');
select cycle_start cs from cycle_bounds(current_date) \gset
-- a package over two cycles, 1,000 in cash in the first
insert into requests (customer_id, patient_id, service_id, scheduled_at, status, source, total, nurse_amount)
  select customer_id, patient_id, service_id, now(), 'in_progress', 'admin', 3000, 600 from requests where id = :'q' returning id w \gset
insert into visits (request_id, nurse_id, starts_at, ends_at, status, nurse_amount, session_no)
  select :'w', :'hn', at, at + interval '1 hour', 'completed', 300, no
  from (values ((:'cs'::date - 10 + time '10:00') at time zone 'Africa/Cairo', 1), ((:'cs'::date + time '10:00') at time zone 'Africa/Cairo', 2)) x(at, no);
insert into payments (request_id, amount, method, kind, status, collected_by_nurse, source, created_at, reviewed_at)
  values (:'w', 1000, 'cash', 'payment', 'confirmed', :'hn', 'nurse', (:'cs'::date - 10 + time '11:00') at time zone 'Africa/Cairo', (:'cs'::date - 10 + time '11:00') at time zone 'Africa/Cairo');
select generate_payouts(:'cs'::date - 1); select generate_payouts(:'cs'::date); select generate_payouts(:'cs'::date);
select t.eq((select sum(deductions) from payouts where nurse_id = :'hn'), 1000::numeric, 'الكاش بيتخصم مرة واحدة بس');
select t.eq((select sum(gross) from payouts where nurse_id = :'hn'), 600::numeric, 'وكل زيارة بتتحسب مرة، مهما التشغيل اتكرر');
select t.login(:'hoda');
select t.eq((select cycle_earnings from my_summary()), 300::numeric, 'الممرض شايف زيارة الدورة دي بس');
select t.eq((select sum(cash) from my_earnings()), 0::numeric, 'والكاش القديم مش باين عليه تاني');
select t.login(:'admin');
-- a visit from the last night of a cycle, closed after that cycle was paid
update payouts set status = 'paid', paid_at = now() where nurse_id = :'hn' and period_start = :'cs'::date - 14;
insert into visits (request_id, nurse_id, starts_at, ends_at, status, nurse_amount, session_no)
  values (:'w', :'hn', (:'cs'::date - 1 + time '20:00') at time zone 'Africa/Cairo', (:'cs'::date + time '20:00') at time zone 'Africa/Cairo', 'completed', 1040, 3);
select generate_payouts();
select t.eq((select gross from payouts where nurse_id = :'hn' and period_start = :'cs'), 1340::numeric, 'زيارة آخر يوم اتقفلت بعد الحساب: بتدخل في اللي بعده');
select t.eq((select gross from payouts where nurse_id = :'hn' and period_start = :'cs'::date - 14), 300::numeric, 'والحساب المدفوع مابيتغيرش');
-- same, when the cycle was not paid yet and only the nightly run is left
insert into visits (request_id, nurse_id, starts_at, ends_at, status, nurse_amount, session_no)
  values (:'w', :'kn', (:'cs'::date - 1 + time '20:00') at time zone 'Africa/Cairo', (:'cs'::date + time '20:00') at time zone 'Africa/Cairo', 'completed', 500, 4);
select generate_payouts();
select t.eq((select gross from payouts where nurse_id = :'kn' and period_start = :'cs'::date - 14), 500::numeric, 'ولو لسه ماتدفعش: بتدخل في دورتها');

-- 7. empty readings
select t.throws(format('select submit_visit_report(%L, %L::jsonb, null, %L, null, %L, null)', :'vf', '{"temp": null}', 'x', 'stable'), '', 'قياس فاضي مايتحفظش');
