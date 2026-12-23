-- 016: wide coverage, auto-send to the nearest available nurses, booking bot, team accounts and activity log
-- Why:
--  * Qareeb now covers a whole city instead of three named areas: the customer gives a district and can drop a map pin,
--    and nurses are matched by distance.
--  * A request from the website or the bot goes straight to the nearest 3 available nurses with approved papers;
--    the first to say "available" takes it, the others are withdrawn, and management still confirms the move.
--  * Mohamed gets a full admin account; the owner (Yousef) sees every page opened and every change made.

-- ================= 1. Coverage =================
insert into zones (name_ar, center_lat, center_lng, active) values
  ('القاهرة', 30.0444, 31.2357, true), ('الجيزة', 30.0131, 31.2089, true)
on conflict (name_ar) do update set active = true;
update zones set active = false where name_ar in ('بدر', 'الشروق', 'مدينتي');
-- every nurse covers both until management narrows it from the nurses page
update nurses set zone_ids = array(select distinct z from unnest(zone_ids || array(
  select id from zones where name_ar in ('القاهرة', 'الجيزة'))) z order by z);

alter table patients add column if not exists district text;
alter table nurses   add column if not exists home_district text;

-- The nurse sets where she lives (from her phone's location) so we can send her the nearest requests
create or replace function set_my_home(p_lat double precision, p_lng double precision, p_district text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if current_nurse_id() is null then raise exception 'الحساب ده مش حساب ممرض'; end if;
  if p_lat not between 21 and 32 or p_lng not between 24 and 37 then raise exception 'المكان ده بره مصر'; end if;
  update nurses set home_lat = p_lat, home_lng = p_lng, home_district = coalesce(nullif(trim(p_district), ''), home_district)
  where id = current_nurse_id();
end $$;
revoke all on function set_my_home(double precision, double precision, text) from public, anon;
grant execute on function set_my_home(double precision, double precision, text) to authenticated;

-- Matching: any covered zone, distance when both sides have a location, same district counts as near
create or replace function suggest_nurses_internal(p_request uuid, p_limit int default 3)
returns table (nurse_id uuid, full_name text, category nurse_category, distance_km numeric, available boolean, points int, rating numeric, score numeric)
language sql stable security definer set search_path = public as $$
  with r as (
    select rq.id, s.kind, s.category, p.zone_id, p.lat, p.lng, p.district,
           (rq.scheduled_at at time zone 'Africa/Cairo') as local_at
    from requests rq join services s on s.id = rq.service_id join patients p on p.id = rq.patient_id
    where rq.id = p_request
  ), slot as (
    select case when extract(hour from local_at) >= 8 and extract(hour from local_at) < 14 then 'morning'::time_slot
                when extract(hour from local_at) >= 14 and extract(hour from local_at) < 22 then 'evening'::time_slot
                else 'night'::time_slot end as s, local_at::date as d from r
  ), c as (
    select n.id, n.full_name, n.category, n.points, n.rating_avg,
           case when n.home_lat is not null and r.lat is not null
                  then 111.0 * sqrt(power(n.home_lat - r.lat, 2) + power((n.home_lng - r.lng) * cos(radians(r.lat)), 2))
                when n.home_district is not null and r.district is not null
                     and lower(trim(n.home_district)) = lower(trim(r.district)) then 2
           end as km,
           coalesce(case r.kind
                      when 'quick'    then a.quick and (slot.s = any(a.quick_slots) or cardinality(a.quick_slots) = 0)
                      when 'shift_12' then a.shift_12
                      when 'shift_24' then a.shift_24
                      else a.quick or a.shift_12 or a.shift_24 end, false) as avail
    from r cross join slot
    join nurses n on n.status = 'approved'
                 and (r.zone_id is null or r.zone_id = any(n.zone_ids))
                 and (n.category = r.category or r.category = 'aide' or (r.category = 'technician' and n.category = 'specialist'))
    left join availability a on a.nurse_id = n.id and a.day = slot.d
    where not exists (select 1 from offers o where o.request_id = r.id and o.nurse_id = n.id and o.status in ('declined', 'expired', 'sent'))
  )
  -- higher is better: availability first, then points and rating, minus 5 per km (unknown distance counts as 8 km)
  select id, full_name, category, round(km::numeric, 1), avail, points, rating_avg,
         round(((case when avail then 1000 else 0 end) + points + coalesce(rating_avg, 4) * 20 - coalesce(km, 8) * 5)::numeric, 1)
  from c order by 8 desc limit p_limit
$$;
revoke all on function suggest_nurses_internal(uuid, int) from public, anon, authenticated;

-- ================= 2. Several nurses can be asked at once =================
drop index if exists one_live_offer_per_request;
create unique index if not exists one_taken_offer_per_request on offers (request_id) where status in ('accepted', 'confirmed');
create unique index if not exists one_open_offer_per_nurse on offers (request_id, nurse_id) where status = 'sent';
alter table visit_events add column if not exists offer_id uuid references offers(id) on delete set null;

insert into settings (key, value) values ('auto_offer_count', '3') on conflict (key) do nothing;

-- One place that applies a nurse's answer, from the app or recorded by phone
create or replace function apply_offer_reply(p_offer uuid, p_available boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare o offers; others boolean;
begin
  select * into o from offers where id = p_offer for update;
  if o.id is null then raise exception 'Offer not found'; end if;
  if o.status = 'withdrawn' then raise exception 'زميل ليك سبقك وأخد الطلب ده'; end if;
  if o.status <> 'sent' then raise exception 'الطلب ده مش مستني رد دلوقتي'; end if;
  if p_available then
    if exists (select 1 from offers where request_id = o.request_id and status in ('accepted', 'confirmed')) then
      raise exception 'زميل ليك سبقك وأخد الطلب ده';
    end if;
    begin
      update offers set status = 'accepted', responded_at = now() where id = p_offer;
    exception when unique_violation then
      raise exception 'زميل ليك سبقك وأخد الطلب ده';
    end;
    update offers set status = 'withdrawn' where request_id = o.request_id and status = 'sent' and id <> p_offer;
    update requests set status = 'nurse_accepted' where id = o.request_id;
    insert into visit_events (request_id, offer_id, type, actor_id, note) values (o.request_id, o.id, 'nurse_accepted', auth.uid(), p_note);
  else
    update offers set status = 'declined', responded_at = now() where id = p_offer;
    others := exists (select 1 from offers where request_id = o.request_id and status = 'sent');
    if not others then update requests set status = 'new' where id = o.request_id and status = 'offered'; end if;
    insert into visit_events (request_id, offer_id, type, actor_id, note)
    values (o.request_id, o.id, 'nurse_declined', auth.uid(), coalesce(p_note, case when others then 'others_pending' end));
  end if;
end $$;
revoke all on function apply_offer_reply(uuid, boolean, text) from public, anon, authenticated;

create or replace function respond_offer(p_offer uuid, p_available boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if (select nurse_id from offers where id = p_offer) is distinct from current_nurse_id() then raise exception 'Not your request'; end if;
  perform apply_offer_reply(p_offer, p_available, null);
end $$;

create or replace function record_offer_reply(p_offer uuid, p_available boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Only management can record a reply'; end if;
  perform apply_offer_reply(p_offer, p_available, 'by_phone');
end $$;

create or replace function send_offer(p_request uuid, p_nurse uuid, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare oid uuid;
begin
  if not is_staff() then raise exception 'Only management can send requests to nurses'; end if;
  if coalesce((select value #>> '{}' from settings where key = 'require_verified_docs'), 'true') = 'true'
     and coalesce((select docs_status from nurses where id = p_nurse), 'missing') <> 'approved' then
    raise exception 'ورق الممرض ده لسه متراجعش. راجعه من صفحة الممرضين الأول';
  end if;
  update offers set status = 'withdrawn' where request_id = p_request and status = 'sent';
  insert into offers (request_id, nurse_id, sent_by, expires_at)
    values (p_request, p_nurse, auth.uid(), now() + make_interval(mins => setting_int('offer_expire_after_minutes', 60)))
    returning id into oid;
  update requests set status = 'offered', admin_note = coalesce(p_note, admin_note) where id = p_request;
  insert into visit_events (request_id, offer_id, type, actor_id, note) values (p_request, oid, 'offer_sent', auth.uid(), p_note);
  return oid;
end $$;

-- Send a new website/bot request to the nearest available nurses with approved papers
create or replace function auto_dispatch(p_request uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  want int := setting_int('auto_offer_count', 3);
  need_docs boolean := coalesce((select value #>> '{}' from settings where key = 'require_verified_docs'), 'true') = 'true';
  rec record; oid uuid; k int := 0;
begin
  if want <= 0 or (select status from requests where id = p_request) <> 'new' then return 0; end if;
  for rec in
    select s.nurse_id from suggest_nurses_internal(p_request, 30) s join nurses n on n.id = s.nurse_id
    where s.available and (not need_docs or n.docs_status = 'approved')
    order by s.score desc limit want
  loop
    insert into offers (request_id, nurse_id, sent_by, expires_at)
    values (p_request, rec.nurse_id, null, now() + make_interval(mins => setting_int('offer_expire_after_minutes', 60)))
    returning id into oid;
    insert into visit_events (request_id, offer_id, type, note) values (p_request, oid, 'offer_sent', 'auto');
    k := k + 1;
  end loop;
  if k > 0 then update requests set status = 'offered' where id = p_request; end if;
  return k;
end $$;
revoke all on function auto_dispatch(uuid) from public, anon, authenticated;

create or replace function trg_auto_dispatch() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform auto_dispatch(new.id);
  return new;
exception when others then
  raise warning 'auto_dispatch failed: %', sqlerrm;   -- never block a booking
  return new;
end $$;
drop trigger if exists requests_auto_dispatch on requests;
-- runs before requests_notify_new (alphabetical), so management's alert already lists who was asked
create trigger requests_auto_dispatch after insert on requests
  for each row when (new.source::text in ('website', 'partner', 'whatsapp', 'bot')) execute function trg_auto_dispatch();

-- Expired offers: the request goes back to management only when nobody else is still deciding
create or replace function run_offer_timers() returns void
language plpgsql security definer set search_path = public as $$
declare o record;
begin
  for o in
    select * from offers
    where status = 'sent' and whatsapp_sent_at is null and expires_at > now()
      and sent_at <= now() - make_interval(mins => setting_int('offer_whatsapp_after_minutes', 30))
    for update skip locked
  loop
    update offers set whatsapp_sent_at = now() where id = o.id;
    insert into visit_events (request_id, offer_id, type, note)
    values (o.request_id, o.id, 'offer_reminder', to_char(o.expires_at at time zone 'Africa/Cairo', 'HH24:MI'));
  end loop;

  for o in select * from offers where status = 'sent' and expires_at <= now() for update skip locked
  loop
    update offers set status = 'expired' where id = o.id;
    if not exists (select 1 from offers where request_id = o.request_id and status = 'sent') then
      update requests set status = 'new' where id = o.request_id and status = 'offered';
      insert into visit_events (request_id, offer_id, type) values (o.request_id, o.id, 'offer_expired');
    end if;
  end loop;
end $$;
revoke all on function run_offer_timers() from public, anon, authenticated;

create or replace function notify_visit_event()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare
  v_url    text := (select value #>> '{}' from settings where key = 'n8n_event_url');
  v_secret text := (select value #>> '{}' from settings where key = 'n8n_webhook_secret');
  r requests; s services; c customers; p patients; z zones; v visits; n nurses; o offers;
  show_address boolean := new.type::text not in ('offer_sent', 'nurse_accepted', 'nurse_declined', 'offer_reminder', 'offer_expired');
  payload jsonb;
begin
  if v_url is null or v_url = '' then return new; end if;

  if new.visit_id is not null then select * into v from visits where id = new.visit_id; end if;
  select * into r from requests where id = coalesce(new.request_id, v.request_id);
  if r.id is null then return new; end if;
  select * into s from services  where id = r.service_id;
  select * into c from customers where id = r.customer_id;
  select * into p from patients  where id = r.patient_id;
  select * into z from zones     where id = p.zone_id;
  if new.offer_id is not null then
    select * into o from offers where id = new.offer_id;
  else
    select * into o from offers where request_id = r.id
      order by (status in ('confirmed', 'accepted')) desc, sent_at desc limit 1;
  end if;
  select * into n from nurses where id = coalesce(v.nurse_id, o.nurse_id);

  payload := jsonb_build_object(
    'event',        new.type,
    'event_id',     new.id,
    'at',           to_char(new.at at time zone 'Africa/Cairo', 'YYYY-MM-DD HH24:MI'),
    'note',         new.note,
    'request',      jsonb_build_object(
                      'id', r.id, 'code', r.code, 'status', r.status, 'urgent', r.urgent,
                      'scheduled_at', to_char(r.scheduled_at at time zone 'Africa/Cairo', 'YYYY-MM-DD HH24:MI'),
                      'service', s.name_ar, 'service_kind', s.kind, 'hours', s.hours,
                      'zone', z.name_ar, 'total', r.total, 'nurse_amount', r.nurse_amount),
    'nurse',        case when n.id is null then null else
                      jsonb_build_object('name', n.full_name, 'phone', n.phone, 'gender', n.gender) end,
    'customer',     jsonb_build_object('name', c.full_name, 'phone', c.phone),
    'patient',      jsonb_build_object(
                      'name', p.full_name, 'age', p.age, 'allergies', p.allergies,
                      'address',   case when show_address then p.address end,
                      'maps_url',  case when show_address and p.lat is not null
                                        then 'https://maps.google.com/?q=' || p.lat || ',' || p.lng end),
    'visit',        case when v.id is null then null else
                      jsonb_build_object('status', v.status, 'late_minutes', v.late_minutes) end,
    'offer',        case when o.id is null then null else
                      jsonb_build_object('status', o.status,
                        'expires_at', to_char(o.expires_at at time zone 'Africa/Cairo', 'HH24:MI')) end
  );

  perform net.http_post(
    url     := v_url,
    body    := payload,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-qareeb-secret', coalesce(v_secret, '')),
    timeout_milliseconds := 5000
  );
  return new;
exception when others then
  raise warning 'notify_visit_event failed: %', sqlerrm;   -- never block the step itself
  return new;
end $$;

create or replace function notify_new_request()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare
  v_url    text := (select value #>> '{}' from settings where key = 'n8n_new_request_url');
  v_secret text := (select value #>> '{}' from settings where key = 'n8n_webhook_secret');
  payload  jsonb;
begin
  if v_url is null or v_url = '' then
    return new;
  end if;

  select jsonb_build_object(
    'event',        'request.created',
    'request_id',   r.id,
    'code',         r.code,
    'status',       r.status,
    'source',       r.source,
    'urgent',       r.urgent,
    'scheduled_at', to_char(r.scheduled_at at time zone 'Africa/Cairo', 'YYYY-MM-DD HH24:MI'),
    'service',      s.name_ar,
    'service_kind', s.kind,
    'hours',        s.hours,
    'customer',     jsonb_build_object('name', c.full_name, 'phone', c.phone),
    'patient',      jsonb_build_object('name', p.full_name, 'age', p.age, 'gender', p.gender,
                                       'diagnosis', p.diagnosis, 'allergies', p.allergies,
                                       'address', p.address, 'district', p.district,
                                       'maps_url', case when p.lat is not null then 'https://maps.google.com/?q=' || p.lat || ',' || p.lng end),
    'auto_offers',  coalesce((select jsonb_agg(n2.full_name order by o2.sent_at) from offers o2 join nurses n2 on n2.id = o2.nurse_id
                              where o2.request_id = r.id and o2.status = 'sent'), '[]'::jsonb),
    'zone',         z.name_ar,
    'partner',      pt.name,
    'price',        jsonb_build_object('total', r.total, 'nurse', r.nurse_amount,
                                       'partner', r.partner_amount, 'company', r.company_amount,
                                       'list', r.list_price, 'discount', r.discount_amount,
                                       'discount_reason', r.discount_reason, 'promo_code', r.promo_code),
    'suggestions',  coalesce((
                      select jsonb_agg(jsonb_build_object(
                               'nurse_id', sn.nurse_id, 'name', sn.full_name, 'category', sn.category,
                               'distance_km', sn.distance_km, 'available', sn.available,
                               'points', sn.points, 'rating', sn.rating))
                      from suggest_nurses_internal(r.id, 3) sn), '[]'::jsonb)
  ) into payload
  from requests r
  join services s  on s.id = r.service_id
  join customers c on c.id = r.customer_id
  join patients p  on p.id = r.patient_id
  left join zones z    on z.id = p.zone_id
  left join partners pt on pt.id = r.partner_id
  where r.id = new.id;

  perform net.http_post(
    url     := v_url,
    body    := payload,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-qareeb-secret', coalesce(v_secret, '')),
    timeout_milliseconds := 5000
  );
  return new;
exception when others then
  -- never block a booking because the alert failed
  raise warning 'notify_new_request failed: %', sqlerrm;
  return new;
end $$;

-- ================= 3. Booking: district, map pin, bot =================
alter type request_source add value if not exists 'bot';
drop function if exists public_book(text, text, text, smallint, text, text, smallint, smallint, timestamptz, boolean, text, text, text, text, text, boolean);
create or replace function public_book(
  p_customer_name text, p_phone text,
  p_patient_name text, p_age smallint, p_gender text, p_address text, p_zone smallint,
  p_service smallint, p_scheduled_at timestamptz, p_urgent boolean default false,
  p_diagnosis text default null, p_allergies text default null, p_note text default null,
  p_promo text default null, p_partner_code text default null,
  p_accept_terms boolean default false,
  p_district text default null, p_lat double precision default null, p_lng double precision default null,
  p_source text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  c customers; pid uuid; pt partners; r requests; open_count int; v_src request_source;
begin
  if not coalesce(p_accept_terms, false) then raise exception 'لازم توافق على الشروط وسياسة الخصوصية'; end if;
  if v_phone like '20%' and length(v_phone) = 12 then v_phone := '0' || substr(v_phone, 3); end if;
  if v_phone !~ '^01[0125][0-9]{8}$' then raise exception 'رقم الموبايل مش صحيح'; end if;
  if coalesce(trim(p_customer_name), '') = '' or coalesce(trim(p_patient_name), '') = '' or coalesce(trim(p_address), '') = '' then
    raise exception 'الاسم والعنوان مطلوبين';
  end if;
  if not exists (select 1 from services where id = p_service and active) then raise exception 'الخدمة مش متاحة'; end if;
  if not exists (select 1 from zones where id = p_zone and active) then raise exception 'المنطقة دي لسه مش متغطية'; end if;
  if p_scheduled_at < now() - interval '10 minutes' or p_scheduled_at > now() + interval '60 days' then
    raise exception 'اختار ميعاد من دلوقتي لحد شهرين قدام';
  end if;
  select count(*) into open_count from requests rq join customers cu on cu.id = rq.customer_id
    where cu.phone = v_phone and rq.status in ('new', 'offered') and rq.created_at > now() - interval '24 hours';
  if open_count >= 3 then raise exception 'عندك طلبات لسه بتتراجع، هنكلمك حالاً'; end if;

  if p_partner_code is not null and trim(p_partner_code) <> '' then
    select * into pt from partners where upper(code) = upper(trim(p_partner_code)) and active;
  end if;

  -- only the server-side bot may label its own bookings
  v_src := case when p_source in ('bot', 'whatsapp') and coalesce(auth.role(), '') = 'service_role' then p_source
                when pt.id is not null then 'partner' else 'website' end::request_source;
  if p_lat is not null and (p_lat not between 21 and 32 or p_lng not between 24 and 37) then p_lat := null; p_lng := null; end if;

  select * into c from customers where customers.phone = v_phone;
  if c.id is null then
    insert into customers (full_name, phone, source, partner_id)
    values (trim(p_customer_name), v_phone, v_src, pt.id)
    returning * into c;
  end if;

  select id into pid from patients
    where customer_id = c.id and lower(trim(full_name)) = lower(trim(p_patient_name)) order by created_at desc limit 1;
  if pid is null then
    insert into patients (customer_id, full_name, age, gender, diagnosis, allergies, address, zone_id, district, lat, lng)
    values (c.id, trim(p_patient_name), p_age, nullif(p_gender, ''), nullif(trim(p_diagnosis), ''), nullif(trim(p_allergies), ''), trim(p_address), p_zone,
            nullif(trim(p_district), ''), p_lat, p_lng)
    returning id into pid;
  else
    update patients set address = trim(p_address), zone_id = p_zone,
      district = coalesce(nullif(trim(p_district), ''), district),
      lat = coalesce(p_lat, case when trim(p_address) = address then lat end), lng = coalesce(p_lng, case when trim(p_address) = address then lng end),
      age = coalesce(p_age, age), diagnosis = coalesce(nullif(trim(p_diagnosis), ''), diagnosis),
      allergies = coalesce(nullif(trim(p_allergies), ''), allergies)
    where id = pid;
  end if;

  insert into requests (customer_id, patient_id, service_id, source, partner_id, scheduled_at, urgent, promo_code, customer_note, terms_accepted_at)
  values (c.id, pid, p_service, v_src, pt.id, p_scheduled_at,
          coalesce(p_urgent, false), nullif(trim(p_promo), ''), nullif(trim(p_note), ''), now())
  returning * into r;

  return jsonb_build_object('code', r.code, 'token', r.track_token, 'total', r.total, 'discount', r.discount_amount);
end $$;
revoke all on function public_book(text, text, text, smallint, text, text, smallint, smallint, timestamptz, boolean, text, text, text, text, text, boolean, text, double precision, double precision, text) from public;
grant execute on function public_book(text, text, text, smallint, text, text, smallint, smallint, timestamptz, boolean, text, text, text, text, text, boolean, text, double precision, double precision, text) to anon, authenticated, service_role;

create table if not exists bot_sessions (
  id          text primary key,            -- 'web:<uuid>' or 'wa:<phone>'
  channel     text not null,
  step        text not null default 'start',
  data        jsonb not null default '{}',
  turns       int not null default 0,
  updated_at  timestamptz not null default now()
);
alter table bot_sessions enable row level security;  -- server only (service role), no policies
revoke all on bot_sessions from anon, authenticated;
grant all on bot_sessions to service_role;

-- ================= 4. Team accounts and activity log =================
alter table profiles add column if not exists is_owner boolean not null default false;
alter table profiles add column if not exists email text;
update profiles p set email = u.email from auth.users u where u.id = p.id and p.email is null;
update profiles p set is_owner = true from auth.users u where u.id = p.id and lower(u.email) = 'youssefotefy98@gmail.com';

create or replace function is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_owner from profiles where id = auth.uid()), false)
$$;
grant execute on function is_owner() to authenticated;

create table if not exists activity_log (
  id          bigserial primary key,
  at          timestamptz not null default now(),
  actor_id    uuid references profiles(id) on delete set null,
  actor_name  text,
  kind        text not null check (kind in ('view', 'action', 'login')),
  action      text not null,
  target      text,
  details     jsonb
);
create index if not exists activity_log_at on activity_log (at desc);
create index if not exists activity_log_actor on activity_log (actor_id, at desc);
alter table activity_log enable row level security;
drop policy if exists owner_reads on activity_log;
create policy owner_reads on activity_log for select to authenticated using (is_owner());
grant select on activity_log to authenticated;
grant all on activity_log to service_role;
grant usage on sequence activity_log_id_seq to service_role;

-- page views and logins, sent by the admin screens
create or replace function log_activity(p_kind text, p_action text, p_target text default null, p_details jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() or p_kind not in ('view', 'login') then return; end if;
  -- the same page opened again within a minute is one view
  if p_kind = 'view' and exists (select 1 from activity_log where actor_id = auth.uid() and kind = 'view'
                                 and action = left(p_action, 120) and at > now() - interval '1 minute') then return; end if;
  insert into activity_log (actor_id, actor_name, kind, action, target, details)
  values (auth.uid(), (select full_name from profiles where id = auth.uid()), p_kind, left(p_action, 120), left(p_target, 200), p_details);
end $$;
revoke all on function log_activity(text, text, text, jsonb) from public, anon;
grant execute on function log_activity(text, text, text, jsonb) to authenticated;

-- every change management makes, straight from the database (cannot be skipped from the screens)
create or replace function audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb; n jsonb; diff jsonb; k text;
begin
  if auth.uid() is null or not is_staff() then return coalesce(new, old); end if;
  o := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  if tg_op = 'UPDATE' then
    diff := '{}';
    for k in select jsonb_object_keys(n) loop
      if k not in ('updated_at', 'created_at') and (o -> k) is distinct from (n -> k) then
        diff := diff || jsonb_build_object(k, jsonb_build_object('from', o -> k, 'to', n -> k));
      end if;
    end loop;
    if diff = '{}' then return new; end if;
  else
    diff := coalesce(n, o) - 'created_at' - 'updated_at';
  end if;
  insert into activity_log (actor_id, actor_name, kind, action, target, details)
  values (auth.uid(), (select full_name from profiles where id = auth.uid()), 'action',
          tg_table_name || '.' || lower(tg_op), coalesce(n ->> 'id', o ->> 'id', n ->> 'key', o ->> 'key'), diff);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['requests', 'offers', 'visits', 'nurses', 'services', 'price_rules', 'settings', 'promo_codes',
                           'partners', 'payouts', 'invoices', 'complaints', 'customers', 'patients', 'availability',
                           'partner_settlements', 'payments', 'profiles']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists %I on %I', t || '_audit', t);
      execute format('create trigger %I after insert or update or delete on %I for each row execute function audit_row()', t || '_audit', t);
    end if;
  end loop;
end $$;
