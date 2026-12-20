-- =====================================================================
-- قريب (Qareeb) — قاعدة البيانات الأساسية على Supabase
-- Migration 001: الجداول، والحالات، والتسعير، والصلاحيات (RLS)
--
-- How to run: Supabase Dashboard → SQL Editor → paste → Run.
-- Safe to run once on an empty project.
--
-- Core flow (management controls every step):
--   request (new) → admin picks a nurse → offer sent → nurse replies available
--   → admin confirms "move" → nurse: on_the_way → arrived → started → handover → completed
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 1. Enums
-- ---------------------------------------------------------------------
create type user_role        as enum ('admin', 'ops', 'nurse', 'partner', 'customer');
create type nurse_category   as enum ('specialist', 'technician', 'aide');
create type nurse_status     as enum ('onboarding', 'approved', 'due_payment', 'banned', 'removed');
create type employment_type  as enum ('employee', 'freelance');
create type service_kind     as enum ('quick', 'shift_12', 'shift_24', 'package');
create type request_source   as enum ('website', 'whatsapp', 'partner', 'phone', 'admin');
create type request_status   as enum (
  'new',                -- وصل، محتاج اختيار ممرض
  'offered',            -- اتبعت لممرض، مستني رده
  'nurse_accepted',     -- الممرض قال متاح، مستني تأكيد الإدارة
  'confirmed',          -- الإدارة أكّدت عليه يتحرك
  'in_progress',        -- الممرض اتحرك أو وصل أو بدأ
  'completed',
  'cancelled'
);
create type offer_status     as enum ('sent', 'accepted', 'declined', 'expired', 'withdrawn', 'confirmed');
create type visit_status     as enum ('scheduled', 'confirmed', 'on_the_way', 'arrived', 'started', 'handed_over', 'completed', 'no_show', 'cancelled');
create type visit_event_type as enum ('offer_sent', 'nurse_accepted', 'nurse_declined', 'admin_confirmed', 'on_the_way', 'arrived', 'started', 'report', 'handover', 'completed', 'cancelled');
create type patient_condition as enum ('stable', 'needs_follow_up', 'urgent');
create type time_slot        as enum ('morning', 'evening', 'night');   -- صباحي 8–2، مسائي 2–10، ليلي 10–8
create type partner_kind     as enum ('pharmacy', 'clinic');
create type applicant_stage  as enum ('applied', 'screening', 'interview', 'test', 'documents', 'accepted', 'rejected');
create type payout_status    as enum ('open', 'approved', 'paid');

-- ---------------------------------------------------------------------
-- 2. People and places
-- ---------------------------------------------------------------------
create table zones (
  id          smallserial primary key,
  name_ar     text not null unique,            -- بدر، الشروق، مدينتي
  zone_fee    numeric(10,2) not null default 0, -- بدل المنطقة
  center_lat  double precision,
  center_lng  double precision,
  active      boolean not null default true
);

create table profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  role        user_role not null,
  full_name   text not null,
  phone       text unique,
  created_at  timestamptz not null default now()
);

create table nurses (
  id            uuid primary key default gen_random_uuid(),
  profile_id    uuid unique references profiles(id) on delete set null,
  code          serial unique,                  -- #1007
  full_name     text not null,
  phone         text not null unique,
  gender        text check (gender in ('male', 'female')),
  category      nurse_category not null,
  employment    employment_type not null default 'freelance',
  status        nurse_status not null default 'onboarding',
  zone_ids      smallint[] not null default '{}',
  home_lat      double precision,
  home_lng      double precision,
  points        integer not null default 0,
  rating_avg    numeric(3,2),
  joined_at     date not null default current_date,
  notes         text,
  created_at    timestamptz not null default now()
);

create table nurse_documents (
  id          uuid primary key default gen_random_uuid(),
  nurse_id    uuid not null references nurses(id) on delete cascade,
  kind        text not null,                    -- national_id, license, syndicate_card, criminal_record, photo
  file_path   text not null,                    -- Supabase Storage path (private bucket)
  expires_on  date,
  verified    boolean not null default false,
  uploaded_at timestamptz not null default now()
);

-- الإتاحة: صف لكل ممرض لكل يوم
create table availability (
  nurse_id     uuid not null references nurses(id) on delete cascade,
  day          date not null,
  quick        boolean not null default false,   -- خدمات سريعة
  quick_slots  time_slot[] not null default '{}',
  shift_12     boolean not null default false,
  shift_24     boolean not null default false,
  submitted_at timestamptz not null default now(),
  primary key (nurse_id, day),
  check (quick or cardinality(quick_slots) = 0)
);

create table partners (
  id            uuid primary key default gen_random_uuid(),
  profile_id    uuid unique references profiles(id) on delete set null,
  kind          partner_kind not null,
  name          text not null,
  code          text not null unique,           -- NOOR12
  phone         text,
  zone_id       smallint references zones(id),
  lat           double precision,
  lng           double precision,
  delivers      boolean not null default false,  -- بتوصّل مستلزمات
  commission_rate numeric(5,4) not null default 0, -- 0.05 = 5%
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);

create table customers (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid unique references profiles(id) on delete set null,
  full_name   text not null,
  phone       text not null unique,
  source      request_source not null default 'website',
  partner_id  uuid references partners(id),
  created_at  timestamptz not null default now()
);

create table patients (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references customers(id) on delete cascade,
  full_name    text not null,
  age          smallint,
  gender       text check (gender in ('male', 'female')),
  diagnosis    text,
  allergies    text,
  address      text not null,
  zone_id      smallint references zones(id),
  lat          double precision,
  lng          double precision,
  created_at   timestamptz not null default now()
);

create table family_members (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references patients(id) on delete cascade,
  full_name   text not null,
  phone       text not null,
  notify      boolean not null default true
);

create table care_plans (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references patients(id) on delete cascade,
  medications jsonb not null default '[]',  -- [{name, dose, times:["10:00","20:00"]}]
  instructions text,
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 3. Services and pricing
-- ---------------------------------------------------------------------
create table services (
  id            smallserial primary key,
  name_ar       text not null,
  kind          service_kind not null,
  category      nurse_category not null,       -- فئة الممرض المطلوبة
  hours         numeric(4,1) not null,
  report_form   text not null default 'general', -- general, wound, elderly ...
  active        boolean not null default true,
  unique (name_ar, category)
);

-- Subtotal = (base + hour_fee × hours + zone_fee) × (1 − discount)
create table price_rules (
  id            serial primary key,
  service_id    smallint not null references services(id),
  zone_id       smallint references zones(id),       -- null = كل المناطق
  base_price    numeric(10,2) not null,
  hour_fee      numeric(10,2) not null default 0,
  discount      numeric(5,4) not null default 0,     -- 0.15 = 15%
  nurse_share   numeric(5,4) not null,               -- 0.65 = 65%
  urgent_markup numeric(5,4) not null default 0,     -- زيادة الطلب المستعجل
  valid_from    date not null default current_date,
  created_at    timestamptz not null default now()
);

create table settings (
  key   text primary key,
  value jsonb not null
);
insert into settings (key, value) values
  ('tax_rate', '0.042'),                 -- assumption from reference system: confirm with accountant
  ('min_company_margin', '0.20'),
  ('payout_cycle_days', '14'),           -- القبض كل أسبوعين
  ('geofence_meters', '200'),
  ('report_window', '{"before_min":30,"after_min":60}');

-- ---------------------------------------------------------------------
-- 4. Requests, offers, visits
-- ---------------------------------------------------------------------
create table requests (
  id             uuid primary key default gen_random_uuid(),
  code           serial unique,                 -- #3062
  customer_id    uuid not null references customers(id),
  patient_id     uuid not null references patients(id),
  service_id     smallint not null references services(id),
  source         request_source not null,
  partner_id     uuid references partners(id),
  scheduled_at   timestamptz not null,
  urgent         boolean not null default false,
  admin_note     text,                          -- ملاحظة للممرض
  status         request_status not null default 'new',
  -- price snapshot at booking time
  subtotal       numeric(10,2),
  nurse_amount   numeric(10,2),
  partner_amount numeric(10,2),
  company_amount numeric(10,2),
  total          numeric(10,2),
  created_by     uuid references profiles(id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- كل مرة الإدارة تبعت الطلب لممرض
create table offers (
  id           uuid primary key default gen_random_uuid(),
  request_id   uuid not null references requests(id) on delete cascade,
  nurse_id     uuid not null references nurses(id),
  status       offer_status not null default 'sent',
  sent_by      uuid references profiles(id),
  sent_at      timestamptz not null default now(),
  responded_at timestamptz,
  confirmed_by uuid references profiles(id),
  confirmed_at timestamptz,
  expires_at   timestamptz
);
create unique index one_live_offer_per_request on offers (request_id)
  where status in ('sent', 'accepted', 'confirmed');

create table rosters (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references requests(id) on delete cascade,
  starts_on   date not null,
  ends_on     date not null,
  check (ends_on >= starts_on)
);

create table visits (
  id           uuid primary key default gen_random_uuid(),
  request_id   uuid not null references requests(id) on delete cascade,
  roster_id    uuid references rosters(id) on delete cascade,
  nurse_id     uuid references nurses(id),
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  status       visit_status not null default 'scheduled',
  late_minutes integer,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table visit_events (
  id         bigserial primary key,
  visit_id   uuid references visits(id) on delete cascade,
  request_id uuid references requests(id) on delete cascade,
  type       visit_event_type not null,
  actor_id   uuid references profiles(id),
  lat        double precision,
  lng        double precision,
  photo_path text,
  note       text,
  at         timestamptz not null default now(),
  check (visit_id is not null or request_id is not null)
);

create table shift_reports (
  id          uuid primary key default gen_random_uuid(),
  visit_id    uuid not null references visits(id) on delete cascade,
  nurse_id    uuid not null references nurses(id),
  vitals      jsonb not null default '{}',   -- {bp:"130/85", pulse:78, temp:37.1, sugar:140, spo2:97}
  medications jsonb not null default '[]',   -- [{name, at, given:true}]
  photo_paths text[] not null default '{}',
  notes       text,
  recorded_at timestamptz not null default now()
);

create table handovers (
  id             uuid primary key default gen_random_uuid(),
  visit_id       uuid not null unique references visits(id) on delete cascade,
  nurse_id       uuid not null references nurses(id),
  condition      patient_condition not null,
  last_dose      jsonb,                       -- {name, at}
  next_dose      jsonb,                       -- {name, at}
  supplies_low   text[] not null default '{}',
  next_nurse_todo text not null,
  shift_summary  text,
  created_at     timestamptz not null default now()
);

create table supply_alerts (
  id           uuid primary key default gen_random_uuid(),
  handover_id  uuid not null references handovers(id) on delete cascade,
  patient_id   uuid not null references patients(id),
  items        text[] not null,
  pharmacy_id  uuid references partners(id),
  status       text not null default 'suggested' check (status in ('suggested', 'ordered', 'delivered', 'dismissed')),
  created_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 5. Quality: regulation, violations, points, ratings
-- ---------------------------------------------------------------------
create table violation_types (
  id        smallserial primary key,
  section   text not null,                  -- مواعيد العمل، الأداء، السلوك، التكرار، الاعتذار
  code      text not null unique,           -- 1-1, 1-3 ...
  name_ar   text not null,
  ladder    jsonb not null                  -- [{"n":1,"action":"warning"},{"n":2,"deduct_shift_ratio":0.5},...]
);

create table violations (
  id             uuid primary key default gen_random_uuid(),
  nurse_id       uuid not null references nurses(id),
  type_id        smallint not null references violation_types(id),
  visit_id       uuid references visits(id),
  occurrence     smallint not null,          -- رقم المرة
  action         text not null,              -- warning / deduction / review / dismissal
  deduction      numeric(10,2) not null default 0,
  auto_detected  boolean not null default false,
  disputed       boolean not null default false,
  created_by     uuid references profiles(id),
  created_at     timestamptz not null default now()
);

create table points_ledger (
  id         bigserial primary key,
  nurse_id   uuid not null references nurses(id) on delete cascade,
  reason     text not null,                 -- on_time_complete, five_star, urgent_cover, late, violation
  points     integer not null,
  visit_id   uuid references visits(id),
  created_at timestamptz not null default now()
);

create table ratings (
  id          uuid primary key default gen_random_uuid(),
  visit_id    uuid not null unique references visits(id) on delete cascade,
  stars       smallint not null check (stars between 1 and 5),
  comment     text,
  created_at  timestamptz not null default now()
);

create table complaints (
  id          uuid primary key default gen_random_uuid(),
  visit_id    uuid references visits(id),
  customer_id uuid references customers(id),
  body        text not null,
  status      text not null default 'open' check (status in ('open', 'investigating', 'closed')),
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 6. Money
-- ---------------------------------------------------------------------
create table invoices (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references requests(id),
  amount      numeric(10,2) not null,
  paid_amount numeric(10,2) not null default 0,
  method      text,                         -- cash, instapay, online
  issued_at   timestamptz not null default now(),
  paid_at     timestamptz
);

create table payouts (                       -- مستحقات الممرض لكل دورة (أسبوعين)
  id           uuid primary key default gen_random_uuid(),
  nurse_id     uuid not null references nurses(id),
  period_start date not null,
  period_end   date not null,
  gross        numeric(10,2) not null default 0,
  bonuses      numeric(10,2) not null default 0,
  deductions   numeric(10,2) not null default 0,
  net          numeric(10,2) generated always as (gross + bonuses - deductions) stored,
  status       payout_status not null default 'open',
  paid_at      timestamptz,
  unique (nurse_id, period_start)
);

create table commissions (
  id          uuid primary key default gen_random_uuid(),
  partner_id  uuid not null references partners(id),
  request_id  uuid not null unique references requests(id),
  amount      numeric(10,2) not null,
  settled     boolean not null default false,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 7. Hiring
-- ---------------------------------------------------------------------
create table applicants (
  id            uuid primary key default gen_random_uuid(),
  full_name     text not null,
  phone         text not null,
  category      nurse_category,
  zone_ids      smallint[] not null default '{}',
  has_license   boolean,
  source        text,                       -- facebook, wuzzuf, referral:<nurse code>
  stage         applicant_stage not null default 'applied',
  interview_at  timestamptz,
  score         smallint,
  notes         text,
  nurse_id      uuid references nurses(id),  -- set when accepted
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 8. Indexes
-- ---------------------------------------------------------------------
create index on requests (status, scheduled_at);
create index on offers (nurse_id, status);
create index on visits (nurse_id, starts_at);
create index on visits (status, starts_at);
create index on visit_events (visit_id, at);
create index on availability (day);
create index on violations (nurse_id, type_id);
create index on points_ledger (nurse_id, created_at);

-- ---------------------------------------------------------------------
-- 9. Helpers
-- ---------------------------------------------------------------------
create or replace function current_role_name() returns user_role
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid()
$$;

create or replace function is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role in ('admin', 'ops') from profiles where id = auth.uid()), false)
$$;

create or replace function current_nurse_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from nurses where profile_id = auth.uid()
$$;

create or replace function current_partner_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from partners where profile_id = auth.uid()
$$;

create or replace function current_customer_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from customers where profile_id = auth.uid()
$$;

create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create trigger requests_touch before update on requests for each row execute function touch_updated_at();
create trigger visits_touch   before update on visits   for each row execute function touch_updated_at();

-- ---------------------------------------------------------------------
-- 10. Pricing: compute and snapshot a request's price
-- ---------------------------------------------------------------------
create or replace function quote_price(p_service smallint, p_zone smallint, p_partner uuid default null, p_urgent boolean default false, p_on date default current_date)
returns table (subtotal numeric, nurse_amount numeric, partner_amount numeric, company_amount numeric, total numeric)
language plpgsql stable as $$
declare
  r price_rules;  s services;  z_fee numeric := 0;  rate numeric := 0;  tax numeric;
begin
  select * into s from services where id = p_service;
  select * into r from price_rules
    where service_id = p_service and (zone_id = p_zone or zone_id is null) and valid_from <= p_on
    order by (zone_id is not null) desc, valid_from desc limit 1;
  if r.id is null then raise exception 'No price rule for service %', p_service; end if;
  select coalesce(zone_fee, 0) into z_fee from zones where id = p_zone;
  if p_partner is not null then select commission_rate into rate from partners where id = p_partner; end if;
  select (value #>> '{}')::numeric into tax from settings where key = 'tax_rate';

  subtotal       := round((r.base_price + r.hour_fee * s.hours + coalesce(z_fee, 0)) * (1 - r.discount) * (1 + case when p_urgent then r.urgent_markup else 0 end), 2);
  nurse_amount   := round(subtotal * r.nurse_share, 2);
  partner_amount := round(subtotal * coalesce(rate, 0), 2);
  company_amount := subtotal - nurse_amount - partner_amount;
  total          := round(subtotal * (1 + coalesce(tax, 0)), 2);
  return next;
end $$;

create or replace function snapshot_request_price() returns trigger language plpgsql as $$
declare q record; z smallint;
begin
  select zone_id into z from patients where id = new.patient_id;
  select * into q from quote_price(new.service_id, z, new.partner_id, new.urgent, (new.scheduled_at at time zone 'Africa/Cairo')::date);
  new.subtotal := q.subtotal;  new.nurse_amount := q.nurse_amount;  new.partner_amount := q.partner_amount;
  new.company_amount := q.company_amount;  new.total := q.total;
  return new;
end $$;

create trigger requests_price before insert on requests for each row
  when (new.subtotal is null) execute function snapshot_request_price();

-- ---------------------------------------------------------------------
-- 11. Nurse suggestions for management (الترشيح)
-- ---------------------------------------------------------------------
create or replace function suggest_nurses(p_request uuid, p_limit int default 3)
returns table (nurse_id uuid, full_name text, category nurse_category, distance_km numeric, available boolean, points int, rating numeric, score numeric)
language sql stable security definer set search_path = public as $$
  with r as (
    select rq.id, s.kind, s.category, p.zone_id, p.lat, p.lng,
           (rq.scheduled_at at time zone 'Africa/Cairo') as local_at
    from requests rq join services s on s.id = rq.service_id join patients p on p.id = rq.patient_id
    where rq.id = p_request
  ), slot as (
    select case when extract(hour from local_at) >= 8 and extract(hour from local_at) < 14 then 'morning'::time_slot
                when extract(hour from local_at) >= 14 and extract(hour from local_at) < 22 then 'evening'::time_slot
                else 'night'::time_slot end as s, local_at::date as d from r
  ), c as (
    select n.id, n.full_name, n.category, n.points, n.rating_avg,
           case when n.home_lat is null or r.lat is null then null
                else 111.0 * sqrt(power(n.home_lat - r.lat, 2) + power((n.home_lng - r.lng) * cos(radians(r.lat)), 2)) end as km,
           coalesce(case r.kind
                      when 'quick'    then a.quick and (slot.s = any(a.quick_slots) or cardinality(a.quick_slots) = 0)
                      when 'shift_12' then a.shift_12
                      when 'shift_24' then a.shift_24
                      else a.quick or a.shift_12 or a.shift_24 end, false) as avail
    from r cross join slot
    join nurses n on n.status = 'approved'
                 and r.zone_id = any(n.zone_ids)
                 and (n.category = r.category or r.category = 'aide' or (r.category = 'technician' and n.category = 'specialist'))
    left join availability a on a.nurse_id = n.id and a.day = slot.d
    where not exists (select 1 from offers o where o.request_id = r.id and o.nurse_id = n.id and o.status = 'declined')
  )
  -- higher is better: availability first, then points and rating, minus 5 per km
  select id, full_name, category, round(km::numeric, 1), avail, points, rating_avg,
         round(((case when avail then 1000 else 0 end) + points + coalesce(rating_avg, 4) * 20 - coalesce(km, 5) * 5)::numeric, 1)
  from c order by 8 desc limit p_limit
$$;

-- ---------------------------------------------------------------------
-- 12. The management-controlled flow
-- ---------------------------------------------------------------------
-- (a) الإدارة تبعت الطلب لممرض
create or replace function send_offer(p_request uuid, p_nurse uuid, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare oid uuid;
begin
  if not is_staff() then raise exception 'Only management can send requests to nurses'; end if;
  update offers set status = 'withdrawn' where request_id = p_request and status = 'sent';
  insert into offers (request_id, nurse_id, sent_by, expires_at)
    values (p_request, p_nurse, auth.uid(), now() + interval '15 minutes') returning id into oid;
  update requests set status = 'offered', admin_note = coalesce(p_note, admin_note) where id = p_request;
  insert into visit_events (request_id, type, actor_id, note) values (p_request, 'offer_sent', auth.uid(), p_note);
  return oid;
end $$;

-- (b) الممرض يرد: متاح أو مش متاح
create or replace function respond_offer(p_offer uuid, p_available boolean)
returns void language plpgsql security definer set search_path = public as $$
declare o offers;
begin
  select * into o from offers where id = p_offer;
  if o.nurse_id is distinct from current_nurse_id() then raise exception 'Not your request'; end if;
  if o.status <> 'sent' then raise exception 'Request is no longer open'; end if;
  update offers set status = case when p_available then 'accepted'::offer_status else 'declined'::offer_status end,
                    responded_at = now() where id = p_offer;
  update requests set status = case when p_available then 'nurse_accepted'::request_status else 'new'::request_status end
    where id = o.request_id;
  insert into visit_events (request_id, type, actor_id)
    values (o.request_id, case when p_available then 'nurse_accepted'::visit_event_type else 'nurse_declined'::visit_event_type end, auth.uid());
end $$;

-- (c) الإدارة تأكّد عليه يتحرك: يتعمل الـ visit
create or replace function confirm_move(p_offer uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare o offers; rq requests; s services; vid uuid;
begin
  if not is_staff() then raise exception 'Only management can confirm'; end if;
  select * into o from offers where id = p_offer;
  if o.status <> 'accepted' then raise exception 'Nurse has not accepted this request'; end if;
  select * into rq from requests where id = o.request_id;
  select * into s from services where id = rq.service_id;
  update offers set status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = now() where id = p_offer;
  update requests set status = 'confirmed' where id = rq.id;
  insert into visits (request_id, nurse_id, starts_at, ends_at, status)
    values (rq.id, o.nurse_id, rq.scheduled_at, rq.scheduled_at + make_interval(mins => (s.hours * 60)::int), 'confirmed')
    returning id into vid;
  insert into visit_events (visit_id, request_id, type, actor_id) values (vid, rq.id, 'admin_confirmed', auth.uid());
  return vid;
end $$;

-- (d) خطوات الممرض: اتحركت، وصلت (مع الـ Geofence)، بدأت
create or replace function nurse_step(p_visit uuid, p_step visit_event_type, p_lat double precision default null, p_lng double precision default null, p_photo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v visits; pt patients; meters numeric; limit_m numeric; next_status visit_status; late int;
begin
  select * into v from visits where id = p_visit;
  if v.nurse_id is distinct from current_nurse_id() then raise exception 'Not your visit'; end if;
  next_status := case p_step when 'on_the_way' then 'on_the_way' when 'arrived' then 'arrived' when 'started' then 'started' else null end;
  if next_status is null then raise exception 'Unsupported step %', p_step; end if;
  if (p_step = 'on_the_way' and v.status <> 'confirmed') or (p_step = 'arrived' and v.status <> 'on_the_way') or (p_step = 'started' and v.status <> 'arrived') then
    raise exception 'Step % is not allowed after %', p_step, v.status;
  end if;
  if p_step = 'arrived' then
    select p.* into pt from patients p join requests r on r.patient_id = p.id where r.id = v.request_id;
    select (value #>> '{}')::numeric into limit_m from settings where key = 'geofence_meters';
    if p_lat is not null and pt.lat is not null then
      meters := 111000.0 * sqrt(power(p_lat - pt.lat, 2) + power((p_lng - pt.lng) * cos(radians(pt.lat)), 2));
      if meters > limit_m and p_photo is null then
        raise exception 'You are % m from the address; take a door photo instead', round(meters);
      end if;
    elsif p_photo is null then
      raise exception 'Location or door photo required';
    end if;
    late := greatest(0, extract(epoch from (now() - v.starts_at)) / 60)::int;
    update visits set late_minutes = nullif(late, 0) where id = p_visit;
  end if;
  update visits set status = next_status where id = p_visit;
  update requests set status = 'in_progress' where id = v.request_id and status = 'confirmed';
  insert into visit_events (visit_id, request_id, type, actor_id, lat, lng, photo_path)
    values (p_visit, v.request_id, p_step, auth.uid(), p_lat, p_lng, p_photo);
end $$;

-- ---------------------------------------------------------------------
-- 13. Row Level Security
-- ---------------------------------------------------------------------
do $$ declare t text; begin
  foreach t in array array['zones','profiles','nurses','nurse_documents','availability','partners','customers','patients',
    'family_members','care_plans','services','price_rules','settings','requests','offers','rosters','visits','visit_events',
    'shift_reports','handovers','supply_alerts','violation_types','violations','points_ledger','ratings','complaints',
    'invoices','payouts','commissions','applicants']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy staff_all on %I for all to authenticated using (is_staff()) with check (is_staff())', t);
  end loop;
end $$;

-- Everyone signed in can read the catalogue
create policy read_zones    on zones    for select to authenticated using (true);
create policy read_services on services for select to authenticated using (active);
create policy read_vtypes   on violation_types for select to authenticated using (true);

-- Own profile
create policy own_profile on profiles for select to authenticated using (id = auth.uid());

-- Nurses: their own record, documents, availability, offers, visits, reports, money and points
create policy nurse_self      on nurses          for select to authenticated using (id = current_nurse_id());
create policy nurse_docs_r    on nurse_documents for select to authenticated using (nurse_id = current_nurse_id());
create policy nurse_docs_w    on nurse_documents for insert to authenticated with check (nurse_id = current_nurse_id());
create policy nurse_avail     on availability    for all    to authenticated using (nurse_id = current_nurse_id()) with check (nurse_id = current_nurse_id());
create policy nurse_offers    on offers          for select to authenticated using (nurse_id = current_nurse_id());
create policy nurse_visits    on visits          for select to authenticated using (nurse_id = current_nurse_id());
create policy nurse_events    on visit_events    for select to authenticated using (visit_id in (select id from visits where nurse_id = current_nurse_id()));
create policy nurse_reports_r on shift_reports   for select to authenticated using (nurse_id = current_nurse_id());
create policy nurse_reports_w on shift_reports   for insert to authenticated with check (
  nurse_id = current_nurse_id() and exists (
    select 1 from visits v, settings s where v.id = visit_id and v.nurse_id = current_nurse_id() and s.key = 'report_window'
      and now() between v.starts_at - make_interval(mins => (s.value->>'before_min')::int)
                    and v.ends_at   + make_interval(mins => (s.value->>'after_min')::int)));
create policy nurse_handover_r on handovers for select to authenticated using (nurse_id = current_nurse_id());
create policy nurse_handover_w on handovers for insert to authenticated with check (
  nurse_id = current_nurse_id() and visit_id in (select id from visits where nurse_id = current_nurse_id()));
create policy nurse_violations on violations    for select to authenticated using (nurse_id = current_nurse_id());
create policy nurse_points     on points_ledger for select to authenticated using (nurse_id = current_nurse_id());
create policy nurse_payouts    on payouts       for select to authenticated using (nurse_id = current_nurse_id());

-- Nurses read the request and patient only while they hold an open offer or an active visit for it
create policy nurse_requests on requests for select to authenticated using (
  id in (select request_id from offers where nurse_id = current_nurse_id() and status in ('sent','accepted','confirmed')));
create policy nurse_patients on patients for select to authenticated using (
  id in (select r.patient_id from requests r join offers o on o.request_id = r.id
         where o.nurse_id = current_nurse_id() and o.status in ('sent','accepted','confirmed')));
create policy nurse_care_plans on care_plans for select to authenticated using (
  patient_id in (select r.patient_id from requests r join visits v on v.request_id = r.id
                 where v.nurse_id = current_nurse_id() and v.status not in ('completed','cancelled')));

-- Partners: their own requests and commissions, no medical details (they cannot read patients)
create policy partner_self     on partners    for select to authenticated using (id = current_partner_id());
create policy partner_requests on requests    for select to authenticated using (partner_id = current_partner_id());
create policy partner_comms    on commissions for select to authenticated using (partner_id = current_partner_id());

-- Customers: their own patients, requests, visits, reports and invoices
create policy customer_self     on customers     for select to authenticated using (id = current_customer_id());
create policy customer_patients on patients      for all    to authenticated using (customer_id = current_customer_id()) with check (customer_id = current_customer_id());
create policy customer_family   on family_members for all   to authenticated using (patient_id in (select id from patients where customer_id = current_customer_id())) with check (patient_id in (select id from patients where customer_id = current_customer_id()));
create policy customer_requests on requests      for select to authenticated using (customer_id = current_customer_id());
create policy customer_visits   on visits        for select to authenticated using (request_id in (select id from requests where customer_id = current_customer_id()));
create policy customer_reports  on shift_reports for select to authenticated using (visit_id in (select v.id from visits v join requests r on r.id = v.request_id where r.customer_id = current_customer_id()));
create policy customer_invoices on invoices      for select to authenticated using (request_id in (select id from requests where customer_id = current_customer_id()));
create policy customer_ratings  on ratings       for insert to authenticated with check (visit_id in (select v.id from visits v join requests r on r.id = v.request_id where r.customer_id = current_customer_id() and v.status = 'completed'));

-- Table access: RLS decides which rows; these grants only open the door.
-- (Self-hosted Supabase no longer grants these by default.)
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
grant execute on function quote_price(smallint, smallint, uuid, boolean, date) to authenticated, service_role;
grant select on zones, services to anon;

-- Live tracking: send changes on these tables to the apps instantly
do $rt$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table requests, offers, visits, visit_events;
  end if;
end $rt$;

-- RPCs callable by signed-in users (each checks its own permission inside)
revoke all on function send_offer(uuid, uuid, text), respond_offer(uuid, boolean), confirm_move(uuid),
                       nurse_step(uuid, visit_event_type, double precision, double precision, text), suggest_nurses(uuid, int) from public;
grant execute on function send_offer(uuid, uuid, text), respond_offer(uuid, boolean), confirm_move(uuid),
                          nurse_step(uuid, visit_event_type, double precision, double precision, text) to authenticated;
grant execute on function suggest_nurses(uuid, int) to authenticated;

-- ---------------------------------------------------------------------
-- 14. Starter data
-- ---------------------------------------------------------------------
insert into zones (name_ar, zone_fee) values ('بدر', 0), ('الشروق', 0), ('مدينتي', 0);  -- set real fees in the dashboard

insert into services (name_ar, kind, category, hours, report_form) values
  ('حقن ومحاليل',      'quick',    'technician', 1,  'general'),
  ('تركيب كانيولا',     'quick',    'technician', 1,  'general'),
  ('غيار جروح',         'quick',    'specialist', 1,  'wound'),
  ('قسطرة',             'quick',    'specialist', 1,  'general'),
  ('قياس سكر وضغط',     'quick',    'aide',       1,  'general'),
  ('رعاية مسنين 12 ساعة', 'shift_12', 'aide',      12, 'elderly'),
  ('رعاية مسنين 24 ساعة', 'shift_24', 'aide',      24, 'elderly'),
  ('شيفت تمريض 12 ساعة', 'shift_12', 'technician', 12, 'general'),
  ('شيفت تمريض 24 ساعة', 'shift_24', 'technician', 24, 'general');
-- Prices are left for the dashboard: insert price_rules once the price list is decided.

insert into violation_types (section, code, name_ar, ladder) values
  ('مواعيد العمل', '1-1', 'التأخير عن الميعاد', '[{"n":1,"action":"warning"},{"n":2,"deduct_shift_ratio":0.5},{"n":3,"deduct_shift_ratio":1},{"n":4,"action":"review"}]'),
  ('مواعيد العمل', '1-3', 'الغياب بدون إذن',     '[{"n":1,"deduct_shift_ratio":2},{"n":2,"deduct_shift_ratio":3},{"n":3,"action":"review"}]'),
  ('مواعيد العمل', '1-4', 'التلاعب في الحضور',  '[{"n":1,"action":"dismissal"}]'),
  ('السلوك',       '3-4', 'التعامل مع العميل من ورا الشركة', '[{"n":1,"action":"dismissal","hold_payout":true}]'),
  ('الاعتذار',     '5-1', 'الاعتذار بعد التأكيد', '[{"n":1,"deduct_shift_ratio":2},{"n":2,"action":"review"}]');
-- The deduction ladders above are drafts: review them with a lawyer before use (labour-law limits apply to employees).
