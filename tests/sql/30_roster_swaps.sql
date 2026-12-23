-- Swapping the nurse on one session or from a date on, open shifts, claims, and renewing a package.
\set admin '00000000-0000-0000-0000-00000000000d'
\set mona 'b0000000'
select t.anon();
select public_book('سمير','01088880000','والد سمير',75::smallint,'male','المهندسين',(select id from zones where name_ar='الجيزة'),1::smallint,now()+interval '1 day 5 hours',false,null,null,null,null,null,true,'المهندسين',30.05,31.20,null,(select id from packages where slug='injections-10')) as b \gset
select id as rid from requests where track_token=(:'b'::jsonb->>'token')::uuid \gset
select t.login('00000000-0000-0000-0000-00000000000d');
select record_payment(:'rid', (select total from requests where id=:'rid'), 'cash');
-- Karim takes it
select id as oid from offers where request_id=:'rid' and nurse_id='10000000-0000-0000-0000-000000000002' \gset
select t.ok(:'oid' <> '', 'عرض الحقن وصل لكريم');
select t.login('00000000-0000-0000-0000-0000000000b2');
select respond_offer(:'oid', true);
select t.login('00000000-0000-0000-0000-00000000000d');
select confirm_move(:'oid');
select t.eq((select count(*)::int from visits where request_id=:'rid' and nurse_id='10000000-0000-0000-0000-000000000002'), 10, 'الـ10 جلسات لكريم');
select id as v3 from visits where request_id=:'rid' and session_no=3 \gset
select id as v6 from visits where request_id=:'rid' and session_no=6 \gset
select id as v9 from visits where request_id=:'rid' and session_no=9 \gset
-- an aide cannot take an injection session
select t.throws(format('select reassign_sessions(%L, %L, %L)', :'v3', '10000000-0000-0000-0000-000000000003', 'one'), 'مش|فئة|ينفع|category', 'مساعد تمريض مايتحطش على جلسة حقن');
-- one session to Mona
select t.lives(format('select reassign_sessions(%L, %L, %L)', :'v3', '10000000-0000-0000-0000-000000000001', 'one'), 'جلسة 3 بس لمنى');
select t.eq((select count(*)::int from visits where request_id=:'rid' and nurse_id='10000000-0000-0000-0000-000000000001'), 1, 'منى معاها جلسة واحدة');
select t.ok(exists (select 1 from visit_events where request_id=:'rid' and type='nurse_changed' and target_nurse='10000000-0000-0000-0000-000000000001'), 'منى اتبلغت بالجلسة الجديدة');
select t.ok(exists (select 1 from visit_events where request_id=:'rid' and type='session_removed' and target_nurse='10000000-0000-0000-0000-000000000002'), 'كريم اتبلغ إن الجلسة اتشالت منه');
-- from session 6 on to Sara
select t.lives(format('select reassign_sessions(%L, %L, %L)', :'v6', '10000000-0000-0000-0000-000000000004', 'rest'), 'من جلسة 6 لآخر الباقة لسارة');
select t.eq((select array_agg(session_no order by session_no) from visits where request_id=:'rid' and nurse_id='10000000-0000-0000-0000-000000000004'), '{6,7,8,9,10}'::smallint[], 'سارة معاها 6 لـ 10');
select t.eq((select array_agg(session_no order by session_no) from visits where request_id=:'rid' and nurse_id='10000000-0000-0000-0000-000000000002'), '{1,2,4,5}'::smallint[], 'كريم فضل معاه 1،2،4،5');
select t.eq((select count(*)::int from visit_events where request_id=:'rid' and type='nurse_changed' and target_nurse='10000000-0000-0000-0000-000000000004'), 1, 'سارة اتبلغت برسالة واحدة للجلسات كلها مش 5 رسايل');
-- busy: Mona cannot be put on a session at the same hour as one she already has
insert into visits (request_id, nurse_id, starts_at, ends_at, status)
  select request_id, '10000000-0000-0000-0000-000000000001', starts_at, ends_at, 'confirmed' from visits where id=:'v9' returning id as clash \gset
select t.throws(format('select reassign_sessions(%L, %L, %L)', :'v9', '10000000-0000-0000-0000-000000000001', 'one'), 'جلسة تانية', 'ممرض عنده زيارة في نفس الوقت مايتحطش');
delete from visits where id=:'clash';
-- open session 9 for anyone to claim, Sara is excluded since she was removed from it
select t.lives(format('select open_sessions(%L, %L, %L)', :'v9', 'one', 'محتاجين حد بدل سارة'), 'جلسة 9 تتفتح لأي حد');
select t.ok((select open_since is not null and nurse_id is null from visits where id=:'v9'), 'الجلسة بقت مفتوحة من غير ممرض');
select t.ok(exists (select 1 from visit_events where request_id=:'rid' and type='shift_open'), 'الممرضين اتبلغوا بالشيفت المفتوح');
select t.ok(not exists (select 1 from visit_events where request_id=:'rid' and type='shift_open' and target_nurse='10000000-0000-0000-0000-000000000004'), 'سارة اللي اتشالت ماتتبلغش');
select t.ok(not exists (select 1 from visit_events where request_id=:'rid' and type='shift_open' and target_nurse='10000000-0000-0000-0000-000000000003'), 'هدى (مساعد) ماتتبلغش بشيفت حقن');
select t.ok((select body->>'address' from net.sent where body->>'event'='shift_open' order by id desc limit 1) is null, 'العنوان مش بيتبعت في رسالة الشيفت المفتوح');
-- Mona sees it and claims; Hoda cannot
select t.login('00000000-0000-0000-0000-0000000000b3');
select t.eq((select count(*)::int from my_open_shifts() where visit_id=:'v9'), 0, 'هدى ماتشوفش الشيفت ده');
select t.throws(format('select claim_shift(%L)', :'v9'), 'مش|ينفع|فئة', 'هدى ماتقدرش تسجل عليه');
select t.login('00000000-0000-0000-0000-0000000000b1');
select t.eq((select count(*)::int from my_open_shifts() where visit_id=:'v9'), 1, 'منى شايفة الشيفت المفتوح');
select t.lives(format('select claim_shift(%L)', :'v9'), 'منى تسجل عليه');
select t.throws(format('select claim_shift(%L)', :'v9'), 'بالفعل', 'مايتسجلش مرتين (والإدارة ماتتبلغش مرتين)');
select t.lives(format('select withdraw_claim(%L)', :'v9'), 'منى تقدر تنسحب');
select t.lives(format('select claim_shift(%L)', :'v9'), 'وترجع تسجل');
select t.login('00000000-0000-0000-0000-0000000000b2');
select t.lives(format('select claim_shift(%L)', :'v9'), 'كريم يسجل كمان');
-- admin picks Mona: she gets it, Karim's claim is closed
select t.login('00000000-0000-0000-0000-00000000000d');
select t.lives(format('select decide_claim((select id from shift_claims where visit_id=%L and nurse_id=%L), true)', :'v9', '10000000-0000-0000-0000-000000000001'), 'الإدارة توافق لمنى');
select t.eq((select nurse_id from visits where id=:'v9'), '10000000-0000-0000-0000-000000000001'::uuid, 'الجلسة بقت باسم منى');
select t.ok((select open_since is null from visits where id=:'v9'), 'الجلسة اتقفلت');
select t.ok((select status <> 'pending' from shift_claims where visit_id=:'v9' and nurse_id='10000000-0000-0000-0000-000000000002'), 'طلب كريم اتقفل');
select t.ok(exists (select 1 from visit_events where request_id=:'rid' and type='shift_claimed' and target_nurse='10000000-0000-0000-0000-000000000001'), 'منى اتبلغت إنها خدت الشيفت');
-- nurse amount follows the session, not the package owner
select generate_payouts(current_date + 1);
-- renew: same nurse, same service, starts after the last session
select renew_package(:'rid') as nid \gset
select t.eq((select sessions from requests where id=:'nid'), 10::smallint, 'التجديد بنفس عدد الجلسات');
select t.ok((select scheduled_at from requests where id=:'nid') > (select max(starts_at) from visits where request_id=:'rid'), 'التجديد يبدأ بعد آخر جلسة');
select t.ok(exists (select 1 from offers where request_id=:'nid' and status='sent'), 'التجديد بعت عرض للممرض');
select t.eq((select package_id from requests where id=:'nid'), (select package_id from requests where id=:'rid'), 'نفس الباقة');
