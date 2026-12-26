-- Marketing: drafts that cannot go out by mistake, tracked links, where each customer came from, spend, and the weekly tool.
\set owner '00000000-0000-0000-0000-00000000000a'
\set admin '00000000-0000-0000-0000-00000000000d'
\set nurse '00000000-0000-0000-0000-0000000000b1'
create function pg_temp.book(p_phone text) returns uuid language plpgsql as $$ declare b jsonb; begin
  b := public_book('عميل التسويق', p_phone, 'مريض التسويق', 60::smallint, 'male', 'المعادي', (select id from zones where name_ar='القاهرة'), 3::smallint, now() + interval '1 day', false, null, null, null, null, null, true, 'المعادي', 30.0, 31.2, null, null);
  return (b ->> 'token')::uuid; end $$;
-- the first content
select t.eq((select count(*)::int from marketing_posts where source_key like 'first-%'), 24, 'أول دفعة محتوى اتحطت');
select t.eq((select count(*)::int from marketing_posts where status <> 'idea' or planned_on is not null), 0, 'كلها مسودات من غير مواعيد');
select t.eq((select count(*)::int from marketing_posts where title || body ~ '(سحب عين|عينات|الأم والمولود|الفيش|[0-9]+ ?(جنيه|ج\M))'), 0, 'مفيش سعر ولا خدمة متوقفة ولا فيش في المحتوى');
select t.eq((select count(*)::int from marketing_posts where kind in ('post','reel') and audience = 'family' and week_no is null), 0, 'كل بوست وريل له مكان في الأسابيع');
-- who
set role anon; select t.anon();
-- the fixture grants every table to everybody, so what is tested here is the row policies
select t.eq((select count(*)::int from marketing_posts), 0, 'زائر مايشوفش المحتوى');
select t.throws('select marketing_click(''fb'')', 'permission', 'زائر مايعدش ضغطات بنفسه');
select t.throws('select admin_marketing(current_date, current_date)', 'permission', 'زائر مايشوفش الأرقام');
select t.throws('select save_marketing_week(''{}'')', 'permission', 'ولا يحط أفكار');
reset role; set role authenticated; select t.login(:'nurse');
select t.eq((select count(*)::int from marketing_posts), 0, 'الممرض مايشوفش المحتوى');
select t.eq((select count(*)::int from marketing_links), 0, 'ولا اللينكات');
select t.throws('select admin_marketing(current_date, current_date)', 'management', 'ولا الأرقام');
select t.throws('select marketing_start(''2031-01-04'')', 'management', 'ولا يحط مواعيد');
select t.throws('insert into marketing_spend (channel, amount) values (''fb_ads'', 10)', 'row-level', 'ولا يسجل صرف');
-- the guard
select t.login(:'admin');
select id as med from marketing_posts where medical order by id limit 1 \gset
select id as hole from marketing_posts where body ~ '\[' order by id limit 1 \gset
select id as plain from marketing_posts where not medical and body !~ '\[' and week_no = 1 order by id limit 1 \gset
select t.throws(format('update marketing_posts set status = ''ready'' where id = %s', :med), 'يراجعها', 'معلومة طبية من غير مراجعة ماتبقاش جاهزة');
select t.throws(format('update marketing_posts set status = ''published'' where id = %s', :hole), 'قوسين', 'كلام ناقص مايتنشرش');
update marketing_posts set checked_at = now() where id = :med;
select t.eq((select checked_by from marketing_posts where id = :med), :'admin'::uuid, 'اسم اللي راجع بيتسجل');
select t.lives(format('update marketing_posts set status = ''ready'' where id = %s', :med), 'بعد المراجعة تبقى جاهزة');
select t.throws(format('update marketing_posts set body = body || '' زيادة'' where id = %s', :med), 'يراجعها', 'تعديل الكلام الطبي وهو جاهز محتاج مراجعة تاني');
select t.lives(format('update marketing_posts set body = body || '' زيادة'', status = ''idea'' where id = %s', :med), 'ويتعدل لو رجع مسودة');
select t.ok((select checked_at is null and checked_by is null from marketing_posts where id = :med), 'والمراجعة القديمة اتشالت');
update marketing_posts set status = 'published' where id = :plain;
select t.ok((select published_at is not null from marketing_posts where id = :plain), 'وقت النشر بيتسجل');
-- the calendar
select t.throws('select marketing_start(''2031-01-05'')', 'سبت', 'البداية لازم سبت');
select marketing_start('2031-01-04');
select t.eq((select min(planned_on) from marketing_posts), '2031-01-04'::date + (select min((week_no - 1) * 7 + day_no) from marketing_posts where status in ('idea','ready')), 'المواعيد بتبدأ من السبت');
select t.ok((select planned_on is null from marketing_posts where id = :plain), 'اللي اتنشر مايتحركش');
select t.eq((select count(*)::int from marketing_posts where planned_on is not null and week_no is null), 0, 'الإعلانات والرسايل من غير ميعاد');
select marketing_start(null);
select t.eq((select count(*)::int from marketing_posts where planned_on is not null), 0, 'والمواعيد بتتشال');
select t.throws('insert into marketing_links (code, label, channel, target) values (''evil'', ''لينك برّه'', ''facebook'', ''//evil.com'')', 'check', 'لينك لموقع تاني مرفوض');
reset role;
-- clicks
set role service_role;
select marketing_click('FB'); select marketing_click('fb'); select marketing_click('fb', false);
select t.eq(marketing_click('nothing'), null::jsonb, 'لينك مش موجود');
reset role;
select t.eq((select sum(n)::int from marketing_clicks where code = 'fb'), 2, 'الضغطات بتتعد، والمعاينة لأ');
-- where from
select pg_temp.book('01066660001') as a \gset
set role anon; select t.anon();
select set_request_origin(:'a', 'ad-elder', 'friend', 'google');
select set_request_origin(:'a', 'fb', null, null);
select t.throws(format('select set_request_channel(%L, ''google'')', :'a'), 'permission', 'زائر مايغيرش المصدر');
reset role;
select t.eq((select came_channel || '/' || came_code || '/' || came_said || '/' || came_by from requests where track_token = :'a'), 'fb_ads/ad-elder/friend/link', 'اللينك أقوى من الكلام، ومرة واحدة');
select pg_temp.book('01066660002') as b \gset
select set_request_origin(:'b', 'no-such', 'friend', 'google');
select t.eq((select came_channel || '/' || came_by from requests where track_token = :'b'), 'friend/said', 'من غير لينك: كلام العميل');
select pg_temp.book('01066660003') as c \gset
select set_request_origin(:'c', null, null, 'google'); select set_request_origin(:'c', null, 'hack', null);
select t.eq((select came_channel || '/' || came_by from requests where track_token = :'c'), 'google/auto', 'ولا ده ولا ده: الصفحة اللي جه منها');
select pg_temp.book('01066660004') as d \gset
update requests set created_at = now() - interval '3 hours' where track_token = :'d';
select set_request_origin(:'d', 'fb', null, null);
select t.ok((select came_channel is null from requests where track_token = :'d'), 'طلب قديم مايتكتبش عليه');
-- WhatsApp from a tracked link, then a booking from the same number
select t.eq(marketing_phone('201066660005'), '01066660005', 'رقم الواتساب بيتكتب زي رقم العميل');
select t.eq(marketing_phone('+966501234567'), '+966501234567', 'والرقم الأجنبي بعلامة +');
select t.ok(marketing_chat('201066660005', 'ad-hospital'), 'محادثة من لينك إعلان');
select t.ok(not marketing_chat('201066660005', 'nope'), 'كود غلط مايتسجلش');
select pg_temp.book('01066660005') as e \gset
select t.eq((select came_channel || '/' || came_code from requests where track_token = :'e'), 'fb_ads/ad-hospital', 'الطلب اتربط بالإعلان');
-- money
set role authenticated; select t.login(:'admin');
insert into marketing_spend (channel, link_code, amount) values ('fb_ads', 'ad-elder', 600);
select t.lives(format('select set_request_channel((select id from requests where track_token = %L), ''maps'')', :'d'), 'الإدارة تحدد المصدر');
select t.throws(format('select set_request_channel((select id from requests where track_token = %L), ''x'')', :'d'), 'مش معروف', 'مصدر غلط مرفوض');
reset role;
update requests set status = 'completed', company_amount = 100 where track_token = :'a';
set role authenticated; select t.login(:'admin');
select admin_marketing((now() at time zone 'Africa/Cairo')::date - 1, (now() at time zone 'Africa/Cairo')::date) as m \gset
select t.eq((select (x ->> 'customers') || '/' || (x ->> 'spend')::numeric::int || '/' || (x ->> 'requests') from jsonb_array_elements(:'m'::jsonb -> 'channels') x where x ->> 'key' = 'fb_ads'), '1/600/2', 'إعلانات: عميل واحد خلص و600 جنيه وطلبين');
select t.eq((select (x ->> 'customers') || '/' || (x ->> 'spend')::numeric::int from jsonb_array_elements(:'m'::jsonb -> 'links') x where x ->> 'code' = 'ad-elder'), '1/600', 'نفس الأرقام على لينك الإعلان');
select t.eq((select sum((x ->> 'requests')::int)::int from jsonb_array_elements(:'m'::jsonb -> 'channels') x),
  (select count(*)::int from requests where (created_at at time zone 'Africa/Cairo')::date >= (now() at time zone 'Africa/Cairo')::date - 1), 'مجموع المصادر = كل الطلبات');
select t.throws('select admin_marketing(current_date, current_date - 1)', 'الفترة', 'فترة مقلوبة مرفوضة');
reset role;
-- the weekly tool
select '{"posts":[{"key":"w1-1","kind":"post","title":"فكرة","body":"كلام"},{"key":"w1-2","kind":"nonsense","title":"فكرة","body":"كلام"}],"actions":[{"key":"w1-a","title":"خطوة","action":"اعمل كذا","evidence":"اتشاف","url":"javascript:alert(1)"}]}' as w \gset
select t.eq(save_marketing_week(:'w'::jsonb)::text, '{"posts": 1, "actions": 1}', 'أفكار الأسبوع اتحفظت، والغلط لأ');
select t.eq(save_marketing_week(:'w'::jsonb)::text, '{"posts": 0, "actions": 0}', 'التشغيل مرتين مايكررش');
select t.ok((select medical and status = 'idea' from marketing_posts where source_key = 'w1-1'), 'لو مش مكتوب إنها مش طبية، بتتراجع');
select t.ok((select source_url is null from marketing_actions where source_key = 'w1-a'), 'لينك مش سليم بيتشال');
set role authenticated; select t.login(:'admin');
select t.throws('select count(*) from marketing_chats', 'permission', 'أرقام الواتساب محدش يقراها، ولا الإدارة');
select t.lives('update marketing_actions set status = ''done'', closed_at = now() where source_key = ''w1-a''', 'الإدارة تقفل الخطوة');
reset role;
