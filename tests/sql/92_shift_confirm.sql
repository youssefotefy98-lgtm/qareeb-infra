-- Making sure the nurse shows up: tomorrow's question, the reminders, replacing a nurse on the way, and who goes back on a visit
\set admin '00000000-0000-0000-0000-00000000000d'
\set karim '00000000-0000-0000-0000-0000000000b2'
\set mona '00000000-0000-0000-0000-0000000000b1'
\set kn '10000000-0000-0000-0000-000000000002'
\set mn '10000000-0000-0000-0000-000000000001'

create or replace function pg_temp.queued(k text, v uuid) returns boolean language plpgsql as $$
begin
  perform t.login('00000000-0000-0000-0000-00000000000d');
  return exists (select 1 from jsonb_array_elements(admin_queue() -> 'items') x where x ->> 'kind' = k and (x ->> 'ref' = v::text or x ->> 'request_id' = (select request_id::text from visits where id = v)));
end $$;
create or replace function pg_temp.happened(k text, v uuid) returns int language sql as $$ select count(*)::int from visit_events where visit_id = v and type::text = k $$;
-- a confirmed request for كريم, who got it two days ago
create or replace function pg_temp.shift(ph text, at timestamptz) returns uuid language plpgsql as $$
declare b jsonb; r uuid; o uuid; v uuid;
begin
  perform t.anon();
  b := public_book('عميل ' || ph, ph, 'مريض ' || ph, 60::smallint, 'male', 'شارع الهرم', (select id from zones where name_ar = 'الجيزة'), 1::smallint, now() + interval '1 hour', false,
                   null, null, null, null, null, true, 'الهرم', 30.04, 31.23, null, null);
  perform t.login('00000000-0000-0000-0000-00000000000d');
  select id into r from requests where track_token = (b ->> 'token')::uuid;
  update requests set payment_status = 'waived', scheduled_at = at where id = r;
  insert into offers (request_id, nurse_id, status, responded_at) values (r, '10000000-0000-0000-0000-000000000002', 'accepted', now() - interval '2 days') returning id into o;
  update requests set status = 'nurse_accepted' where id = r;
  v := confirm_move(o);
  update visits set nurse_since = now() - interval '2 days' where id = v;
  return v;
end $$;
update visits set status = 'cancelled' where nurse_id in (:'kn', :'mn') and status not in ('completed', 'cancelled', 'no_show');
-- an hour of today, or of tomorrow, in Cairo
create or replace function pg_temp.cairo(d int, h numeric) returns timestamptz language sql as $$
  select ((now() at time zone 'Africa/Cairo')::date + d + make_interval(mins => (h * 60)::int)) at time zone 'Africa/Cairo' $$;

-- 1. the question
select pg_temp.shift('01099910001', pg_temp.cairo(2, 8)) a \gset
select run_confirm_timers(pg_temp.cairo(1, 11.5));
select t.eq(pg_temp.happened('confirm_ask', :'a'), 0, 'قبل الضهر: لسه مابيتسألش');
select run_confirm_timers(pg_temp.cairo(1, 12.1)); select run_confirm_timers(pg_temp.cairo(1, 12.2));
select t.eq(pg_temp.happened('confirm_ask', :'a'), 1, 'الضهر قبلها بيوم: بيتسأل مرة واحدة');
select t.eq((select note from visit_events where visit_id = :'a' and type::text = 'confirm_ask'), 'بكرة الساعة 8:00 ص', 'والرسالة فيها الميعاد');
select t.eq(back_out_by(pg_temp.cairo(1, 20)), 'بكرة الساعة 8:00 ص', 'والرسالة فيها آخر ميعاد يبلّغ فيه');
select t.ok(back_out_by(now() + interval '11 hours') is null, 'وبعد ما الميعاد ده يعدي مابيتكتبش');
select t.ok((select bool_or(body::text like '%back_out_by%') from net.sent where body::text like '%confirm_ask%'), 'والميعاد ده واصل لكود الرسايل');
select t.login(:'karim');
select t.eq((select count(*)::int from my_confirmations() where visit_id = :'a' and confirmed_at is null), 1, 'والسؤال ظاهر في التطبيق');
select t.login(:'mona');
select t.eq((select count(*)::int from my_confirmations()), 0, 'مش ظاهر لممرض تاني');
select t.throws(format('select confirm_shift(%L)', :'a'), 'مش بتاعتك', 'ومحدش يأكد مكان غيره');
update visits set confirm_asked_at = pg_temp.cairo(1, 12.1) where id = :'a';
select run_confirm_timers(pg_temp.cairo(1, 14));
select t.eq(pg_temp.happened('confirm_reminder', :'a'), 0, 'بعد ساعتين: لسه');
select run_confirm_timers(pg_temp.cairo(1, 15.2)); select run_confirm_timers(pg_temp.cairo(1, 15.3));
select t.eq(pg_temp.happened('confirm_reminder', :'a'), 1, 'بعد 3 ساعات من غير رد: تذكير واحد');
select t.ok(not pg_temp.queued('not_confirmed', :'a'), 'الإدارة لسه ماتشغلتش');
select run_confirm_timers(pg_temp.cairo(1, 18.2)); select run_confirm_timers(pg_temp.cairo(1, 18.3));
select t.eq(pg_temp.happened('not_confirmed', :'a'), 1, 'بعد 6 ساعات: الإدارة بتتبلغ مرة');
select t.ok(pg_temp.queued('not_confirmed', :'a'), 'وبيظهر في قايمة الإدارة');
select t.login(:'karim');
select confirm_shift(:'a'); select confirm_shift(:'a');
select t.eq(pg_temp.happened('shift_confirmed', :'a'), 1, 'أكّد: بيتسجل مرة');
select t.ok(not pg_temp.queued('not_confirmed', :'a'), 'وبيتشال من القايمة');

-- 2. when nobody is asked, and nights
select pg_temp.shift('01099910002', pg_temp.cairo(2, 13)) b \gset
select run_confirm_timers(pg_temp.cairo(1, 23)); select run_confirm_timers(pg_temp.cairo(2, 3));
select t.eq(pg_temp.happened('confirm_ask', :'b'), 0, 'بالليل محدش بيتبعتله');
update offers set responded_at = pg_temp.cairo(1, 13) where request_id = (select request_id from visits where id = :'b');
select run_confirm_timers(pg_temp.cairo(1, 14));
select t.eq(pg_temp.happened('confirm_ask', :'b'), 0, 'وافق على الطلب بعد الضهر: دي إجابته');
update offers set responded_at = now() - interval '2 days' where request_id = (select request_id from visits where id = :'b');
select run_confirm_timers(pg_temp.cairo(1, 19.5));
update visits set confirm_asked_at = pg_temp.cairo(1, 19.5) where id = :'b';
select run_confirm_timers(pg_temp.cairo(1, 21.1));
select t.eq(pg_temp.happened('not_confirmed', :'b'), 1, 'اتسأل متأخر: الإدارة بتعرف 9 بالليل مش بعد نص الليل');
-- management confirms after a call; a new time asks again
select t.login(:'admin');
select confirm_shift(:'b');
select t.eq((select note from visit_events where visit_id = :'b' and type::text = 'shift_confirmed'), 'بالتليفون', 'الإدارة بتسجل التأكيد بالتليفون');
update visits set starts_at = starts_at + interval '1 day', ends_at = ends_at + interval '1 day' where id = :'b';
select t.ok((select nurse_confirmed_at is null and confirm_asked_at is null from visits where id = :'b'), 'الميعاد اتغير: التأكيد القديم مابيتحسبش');

-- 3. two hours before, one hour before
select pg_temp.shift('01099910003', now() + interval '2 hours 10 minutes') c \gset
select run_visit_timers();
select t.eq(pg_temp.happened('visit_reminder', :'c'), 0, 'قبلها بأكتر من ساعتين: لسه');
update visits set starts_at = now() + interval '115 minutes', ends_at = now() + interval '175 minutes' where id = :'c';
select run_visit_timers(); select run_visit_timers();
select t.eq(pg_temp.happened('visit_reminder', :'c'), 1, 'قبلها بساعتين: تذكير واحد');
select t.eq(pg_temp.happened('not_moving', :'c'), 0, 'والإدارة لسه');
update visits set starts_at = now() + interval '59 minutes', ends_at = now() + interval '119 minutes' where id = :'c';
select run_visit_timers(); select run_visit_timers();
select t.eq(pg_temp.happened('not_moving', :'c'), 1, 'قبلها بساعة ولسه ماتحركش: الإدارة بتتبلغ مرة');
select t.ok(pg_temp.queued('not_moving', :'c'), 'وبيظهر في القايمة');
-- the one who takes over gets twenty minutes, then her own reminder
select t.login(:'admin');
select reassign_sessions(:'c', :'mn', 'one');
select t.ok(not pg_temp.queued('not_moving', :'c'), 'البديل لسه واخدها: مفيش تنبيه في ساعتها');
select t.eq((select kind || was_moving::text from shift_dropouts where visit_id = :'c' and nurse_id = :'kn'), 'replacedfalse', 'والأول اتسجل عليه إنه اتبدل بعد التنبيه');
update visits set nurse_since = now() - interval '21 minutes' where id = :'c';
select run_visit_timers();
select t.eq(pg_temp.happened('visit_reminder', :'c'), 3, 'والبديل بيوصله تذكير باسمه');
select t.ok(pg_temp.queued('not_moving', :'c'), 'وبعد 20 دقيقة بيتحسب عليه');

-- 4. broke down after setting off
select pg_temp.shift('01099910004', now() + interval '40 minutes') d \gset
select t.login(:'karim');
select nurse_step(:'d', 'on_the_way', 30.05, 31.20);
select visit_problem(:'d', 'other', 'العربية عطلت');
select t.ok(pg_temp.queued('problem', :'d'), 'الإدارة شايفة البلاغ');
select t.login(:'admin');
update visits set status = 'cancelled' where id = :'c';
select t.lives(format('select reassign_sessions(%L, %L, %L)', :'d', :'mn', 'one'), 'ممرض عطل في الطريق: بيتبدل');
select t.eq((select status::text || (nurse_id = :'mn')::text || coalesce(problem_kind, '-') from visits where id = :'d'), 'confirmedtrue-', 'والبديل بيبدأ من الأول');
select t.ok(not pg_temp.queued('problem', :'d'), 'وبلاغ الأول بيتقفل');
select t.eq((select was_moving from shift_dropouts where visit_id = :'d' and nurse_id = :'kn'), true, 'ومتسجل إنه كان اتحرك');
select t.login(:'mona');
select t.lives(format('select nurse_step(%L, %L, 30.05, 31.20)', :'d', 'on_the_way'), 'والبديل يقدر يتحرك');
select nurse_step(:'d', 'arrived', 30.04, 31.23);
select t.login(:'admin');
select t.lives(format('select open_sessions(%L, %L)', :'d', 'one'), 'وعند الباب كمان: تتعرض على غيره');
select t.eq((select status::text from visits where id = :'d' and nurse_id is null), 'confirmed', 'وترجع من غير ممرض');
update visits set status = 'cancelled' where id = :'d';
select pg_temp.shift('01099910005', now() - interval '10 minutes') e \gset
select t.login(:'karim');
select nurse_step(:'e', 'on_the_way', 30.05, 31.20); select nurse_step(:'e', 'arrived', 30.04, 31.23); select nurse_step(:'e', 'started');
select t.login(:'admin');
select t.throws(format('select reassign_sessions(%L, %L, %L)', :'e', :'mn', 'one'), 'مفيش جلسات', 'بعد ما الزيارة بدأت: لأ');
update visits set status = 'cancelled' where id = :'e';

-- 5. going back on a confirmed day
select pg_temp.shift('01099910006', now() + interval '20 hours') f \gset
select t.login(:'karim');
select confirm_shift(:'f');
select t.throws(format('select back_out(%L, %L)', :'f', 'zzz'), 'اختار السبب', 'لازم سبب');
select t.throws(format('select back_out(%L, %L)', :'f', 'other'), 'اكتب السبب', 'وسبب تاني يتكتب');
select back_out(:'f', 'sick', 'سخونية');
select t.eq((select kind || was_confirmed::text || reason || note from shift_dropouts where visit_id = :'f'), 'backed_outtruesickسخونية', 'الاعتذار متسجل بسببه وإنه كان مأكد');
select t.ok((select nurse_out_at is not null from visits where id = :'f'), 'والأسرة بتتبلغ وتقدر تلغي من غير رسوم');
select t.eq((select count(*)::int from my_confirmations() where visit_id = :'f'), 0, 'والسؤال بيختفي');
select t.throws(format('select confirm_shift(%L)', :'f'), 'اعتذار', 'ومايأكدش بعد ما اعتذر');
set role authenticated;
select t.throws('insert into shift_dropouts (visit_id, nurse_id, kind, starts_at) select id, nurse_id, ''no_show'', now() from visits limit 1', 'permission', 'والممرض مايكتبش في السجل بنفسه');
select t.eq((select count(*)::int from shift_dropouts), 0, 'ولا يقراه');
select t.throws(format('select decide_dropout(%L, true)', gen_random_uuid()), 'Only management', 'ولا يقرر العذر');
reset role;
update visits set starts_at = now() + interval '30 minutes' where id = :'f';
select run_visit_timers();
select t.eq(pg_temp.happened('visit_reminder', :'f') + pg_temp.happened('not_moving', :'f'), 0, 'اللي اعتذر مابيوصلوش تذكير');
select t.login(:'admin');
select decide_dropout((select id from shift_dropouts where visit_id = :'f'), true);
select t.eq((select excused from shift_dropouts where visit_id = :'f'), true, 'الإدارة: بعذر');
select t.eq((select count(*)::int from points_ledger where visit_id = :'f'), 0, 'ومفيش نقط بتتخصم لوحدها');
update visits set status = 'cancelled' where id = :'f';
-- said no, then went after all
select pg_temp.shift('01099910007', now() + interval '1 hour') g \gset
select t.login(:'karim');
select back_out(:'g', 'transport'); select nurse_step(:'g', 'on_the_way', 30.05, 31.20);
reset role;
select t.eq((select count(*)::int from shift_dropouts where visit_id = :'g'), 0, 'اتحرك في الآخر: الاعتذار بيتشال');
update visits set status = 'cancelled' where id = :'g';

-- 6. never went
select pg_temp.shift('01099910008', now() + interval '1 hour') h \gset
select t.login(:'admin');
select t.throws(format('select record_no_show(%L)', :'h'), 'بعد الميعاد', 'قبل الميعاد: لأ');
update visits set starts_at = now() - interval '20 minutes' where id = :'h';
select record_no_show(:'h');
select t.eq((select kind from shift_dropouts where visit_id = :'h'), 'no_show', 'ماراحش: متسجل');
select t.eq((refund_quote((select request_id from visits where id = :'h'), 'customer') ->> 'owes')::numeric, 0::numeric, 'والعميل يلغي من غير رسوم');
select t.login(:'karim');
select t.throws(format('select record_no_show(%L)', :'h'), 'Only management', 'الممرض مايسجلش كده');

-- 7. the policy. كريم starts with 100 points and has not accepted the clause about the pay
reset role;
create or replace function pg_temp.drop_out(ph text, notice interval, k text default 'backed_out') returns uuid language plpgsql as $$
declare v uuid := pg_temp.shift(ph, now() + interval '30 days'); d uuid;
begin
  insert into shift_dropouts (visit_id, nurse_id, kind, starts_at) values (v, '10000000-0000-0000-0000-000000000002', k, now() + notice) returning id into d;
  update visits set status = 'cancelled', nurse_amount = 500 where id = v;
  return d;
end $$;
delete from shift_dropouts; update nurses set points = 100 where id = :'kn';
select pg_temp.drop_out('01099910011', '20 hours') p1 \gset
select decide_dropout(:'p1', false); select decide_dropout(:'p1', false);
select t.eq((select points from nurses where id = :'kn'), 90, 'قبلها بأكتر من 12 ساعة: ناقص 10 مرة واحدة');
select t.ok(not nurse_paused(:'kn'), 'ومن غير إيقاف');
select t.eq((select amount from shift_dropouts where id = :'p1'), 0::numeric, 'ماوافقش على بند الخصم: مفيش خصم');
select t.eq((select count(*)::int from visit_events where target_nurse = :'kn' and type::text = 'penalty'), 1, 'والممرض بيتبلغ');
select decide_dropout(:'p1', true);
select t.eq((select points from nurses where id = :'kn'), 100, 'العذر اتقبل بعدها: النقط بترجع');
select t.login(:'karim'); select accept_contract();
select t.ok((select penalty_terms_at is null from nurses where id = :'kn'), 'البند لسه مش معروض: الموافقة على العقد ماتشملهوش');
update settings set value = 'true' where key = 'penalty_terms_live';
select accept_contract();
select t.ok((select penalty_terms_at is not null from nurses where id = :'kn'), 'البند معروض ووافق');
update nurses set penalty_terms_at = now() - interval '1 day' where id = :'kn';
select pg_temp.drop_out('01099910012', '5 hours') p2 \gset
select decide_dropout(:'p2', false);
select t.eq((select points from nurses where id = :'kn'), 75, 'قبلها بأقل من 12 ساعة: ناقص 25');
select t.ok((select paused_until between now() + interval '2 days 23 hours' and now() + interval '3 days' from nurses where id = :'kn'), 'وإيقاف 3 أيام');
select t.eq((select amount from shift_dropouts where id = :'p2'), 100::numeric, 'وخصم 20% من 500');
select t.ok(not nurse_can_take(:'kn', 1::smallint), 'الموقوف مابياخدش شغل جديد');
select pg_temp.shift('01099910016', now() + interval '3 days') m \gset
update visits set nurse_id = :'mn' where id = :'m';
select t.throws(format('select reassign_sessions(%L, %L, %L)', :'m', :'kn', 'one'), 'موقوف', 'والإدارة بتعرف إنه موقوف');
select t.login(:'karim');
select t.eq(jsonb_array_length(my_standing() -> 'taken'), 1, 'والخصم ظاهر عنده');
-- pay
select t.login(:'admin');
create temp table before_pay as select coalesce(sum(deductions), 0) d from payouts where nurse_id = :'kn' and status = 'open';
select generate_payouts(); select generate_payouts();
select t.eq((select count(*)::int from shift_dropouts where id = :'p2' and payout_id is not null), 1, 'الخصم دخل في التسوية');
select t.eq((select p.deductions from payouts p join shift_dropouts d on d.payout_id = p.id where d.id = :'p2') - coalesce((select sum(case when m.kind = 'refund' then -m.amount else m.amount end) from payments m where m.payout_id = (select payout_id from shift_dropouts where id = :'p2')), 0), 100::numeric, 'مرة واحدة');
-- second and third time
select pg_temp.drop_out('01099910013', '20 hours') p3 \gset
select decide_dropout(:'p3', false);
select t.ok((select paused_until > now() + interval '6 days' from nurses where id = :'kn'), 'تاني مرة في 60 يوم: أسبوع');
select pg_temp.drop_out('01099910014', '20 hours') p4 \gset
select decide_dropout(:'p4', false);
select t.eq((select paused_hold::text || (select occurrence from shift_dropouts where id = :'p4') from nurses where id = :'kn'), 'true3', 'تالت مرة: يقف لحد ما الإدارة تقرر');
select lift_pause(:'kn');
select t.ok(not nurse_paused(:'kn'), 'الإدارة بترفع الإيقاف');
update shift_dropouts set at = now() - interval '61 days' where id in (:'p2', :'p3', :'p4');
select pg_temp.drop_out('01099910015', '-1 hours', 'no_show') p5 \gset
select decide_dropout(:'p5', false);
select t.eq((select occurrence || pause_hold::text || points_listed from shift_dropouts where id = :'p5'), '1true50', 'ماراحش: ناقص 50 ويقف، والقديم من 60 يوم مابيتحسبش');
update payouts set status = 'paid' where id = (select payout_id from shift_dropouts where id = :'p2');
select t.throws(format('select decide_dropout(%L, true)', :'p2'), 'اتدفع', 'خصم اتدفع حسابه مايتلغيش من هنا');
select t.login(:'karim');
select t.throws(format('select lift_pause(%L)', :'kn'), 'Only management', 'الممرض مايرفعش الإيقاف عن نفسه');
select lift_pause(:'kn') from (select t.login(:'admin')) x;
update settings set value = 'false' where key = 'penalty_terms_live';
