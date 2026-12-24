-- Customers who asked the bot for a person: one line per conversation, with a number to call, until management closes it.
\set admin '00000000-0000-0000-0000-00000000000d'
create function pg_temp.chat(p text) returns jsonb language sql as $$ select coalesce(jsonb_agg(i), '[]') from jsonb_array_elements(admin_queue()->'items') i where i->>'kind' like 'bot_%' and i->>'detail' like p $$;
select t.login(:'admin');
insert into bot_handoffs (session_id, channel, kind, phone, reason) values ('web:chat-one-1', 'web', 'human', null, 'عايز أكلم حد');
select t.eq(pg_temp.chat('عايز أكلم حد')->0->>'level', '1', 'من غير رقم: آخر القايمة');
insert into bot_handoffs (session_id, channel, kind, phone, reason) values ('web:chat-one-1', 'web', 'human', '01099998888', '01099998888');
select t.eq(jsonb_array_length(pg_temp.chat('%')), 1, 'المحادثة الواحدة سطر واحد');
select t.eq(pg_temp.chat('%')->0->>'phone', '01099998888', 'برقمه بعد ما كتبه');
select t.eq(pg_temp.chat('%')->0->>'detail', 'عايز أكلم حد', 'وبكلامه الأصلي مش بالرقم');
select t.eq(pg_temp.chat('%')->0->>'level', '2', 'وبقى من اللي مستنيين');
select t.eq(pg_temp.chat('%')->0->>'title', 'عميل من شات الموقع', 'عميل جديد مالوش اسم');
insert into customers (full_name, phone) values ('عميلة الشات', '01099998888');
select t.eq(pg_temp.chat('%')->0->>'title', 'عميلة الشات', 'عميل معروف يظهر باسمه');
insert into bot_handoffs (session_id, channel, kind, phone, reason) values ('wa:201055554444', 'whatsapp', 'emergency', '01055554444', 'بابا مش بيتنفس');
select t.eq(pg_temp.chat('بابا%')->0->>'level', '3', 'الطوارئ فوق');
insert into bot_handoffs (session_id, channel, kind, phone, reason, created_at) values ('web:old-one-22', 'web', 'human', null, 'قديم', now() - interval '2 days');
select t.eq(jsonb_array_length(pg_temp.chat('قديم')), 0, 'من غير رقم بيختفي بعد يوم');
select t.eq((select i->>'phone' from jsonb_array_elements(admin_queue()->'items') with ordinality x(i, n) where i->>'level' = '2' order by n limit 1), '01099998888', 'أول واحد في المستنيين');
-- closing
select (pg_temp.chat('عايز%')->0->>'ref') as cid \gset
insert into bot_handoffs (session_id, channel, kind, phone, reason) values ('web:chat-one-1', 'web', 'complaint', '01099998888', 'محدش كلمني');
select t.lives(format('select close_bot_handoff(%s)', :'cid'), 'الإدارة تقفل المحادثة');
select t.eq(pg_temp.chat('%')->1->>'detail', 'محدش كلمني', 'اللي اتكتب بعدها يفضل ظاهر');
select t.eq((select closed_by from bot_handoffs where id = :'cid'::bigint), :'admin'::uuid, 'متسجل مين قفلها');
set role anon; select t.anon();
select t.throws(format('select close_bot_handoff(%s)', :'cid'), 'permission', 'زائر مايقفلش');
reset role; set role authenticated; select t.login('00000000-0000-0000-0000-0000000000b2');
select t.throws(format('select close_bot_handoff(%s)', :'cid'), 'management', 'الممرض مايقفلش');
select t.eq((select count(*)::int from bot_handoffs), 0, 'الممرض مايشوفش أرقام العملاء');
reset role;
