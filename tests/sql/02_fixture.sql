-- Test data: management, four working nurses (all approved, papers ok, contract signed), 40 days of availability.
-- what the migrations really left open to visitors, kept for 88_security.sql. The grant after it is for the tests only:
-- it lets them check that the row rules hide the rows even if a table is opened by mistake.
create table t.visitor_tables as select relname::text, p from pg_class c, unnest(array['select','insert','update','delete']) p
  where relnamespace = 'public'::regnamespace and relkind in ('r','v','m','p') and has_table_privilege('anon', c.oid, p);
grant select on all tables in schema public to anon;
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-00000000000a','owner@test'), ('00000000-0000-0000-0000-00000000000d','admin@test'),
 ('00000000-0000-0000-0000-0000000000b1','n1@test'), ('00000000-0000-0000-0000-0000000000b2','n2@test'),
 ('00000000-0000-0000-0000-0000000000b3','n3@test'), ('00000000-0000-0000-0000-0000000000b4','n4@test');
insert into profiles (id, role, full_name, phone, is_owner, email) values
 ('00000000-0000-0000-0000-00000000000a','admin','يوسف','01000000001',true,'owner@test'),
 ('00000000-0000-0000-0000-00000000000d','admin','محمد سامح','01000000002',false,'admin@test'),
 ('00000000-0000-0000-0000-0000000000b1','nurse','منى','01100000001',false,null),
 ('00000000-0000-0000-0000-0000000000b2','nurse','كريم','01100000002',false,null),
 ('00000000-0000-0000-0000-0000000000b3','nurse','هدى','01100000003',false,null),
 ('00000000-0000-0000-0000-0000000000b4','nurse','سارة','01100000004',false,null);
insert into nurses (id, profile_id, full_name, phone, gender, category, status, docs_status, zone_ids, home_lat, home_lng, contract_accepted_at, license_number, license_expires_on) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b1','منى','01100000001','female','specialist','approved','approved',
   array[(select id from zones where name_ar='القاهرة'),(select id from zones where name_ar='الجيزة')], 30.05, 31.24, now(), 'L1', current_date + 400),
 ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000b2','كريم','01100000002','male','technician','approved','approved',
   array[(select id from zones where name_ar='القاهرة'),(select id from zones where name_ar='الجيزة')], 30.06, 31.25, now(), 'L2', current_date + 400),
 ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000b3','هدى','01100000003','female','aide','approved','approved',
   array[(select id from zones where name_ar='القاهرة'),(select id from zones where name_ar='الجيزة')], 30.04, 31.23, now(), null, null),
 ('10000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-0000000000b4','سارة','01100000004','female','specialist','approved','approved',
   array[(select id from zones where name_ar='القاهرة'),(select id from zones where name_ar='الجيزة')], 30.07, 31.26, now(), 'L4', current_date + 400);
insert into availability (nurse_id, day, quick, quick_slots, shift_12, shift_24)
 select n.id, d::date, true, '{morning,evening,night}', true, true
 from nurses n, generate_series(current_date, current_date + 40, interval '1 day') d;
-- the older suites check the way where management prices every request; 98_auto_pricing.sql turns the automatic price on
update settings set value = 'true' where key = 'price_review_required';
