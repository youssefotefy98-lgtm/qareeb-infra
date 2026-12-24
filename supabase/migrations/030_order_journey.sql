-- =========================================================
-- 030: the order journey, from the request until the nurse is at the door
--
-- 1. Expected arrival: set when the nurse presses "on the way", from the distance. An estimate, not live tracking.
-- 2. Door code: 4 digits shown to the family and to the nurse, so the family can check who is at the door.
--    It changes when the session moves to another nurse.
-- 3. "I'll be late" (moves the expected arrival and tells the family) and "I have a problem" (alerts management).
-- 4. Offers: shorter reply window for urgent and near requests. When everyone asked automatically declines or
--    does not reply, the next nurses are asked automatically; management is alerted only when nobody is left.
-- 5. The nurse sees what she needs to decide (distance, age, condition) and what an accepted request waits for.
--    The patient's name and address still appear only after management confirms.
-- 6. Tracking follows the current session of a package. Before, it followed the last one.
-- =========================================================

alter type visit_event_type add value if not exists 'nurse_late';
alter type visit_event_type add value if not exists 'nurse_problem';

insert into settings (key, value) values
  ('offer_expire_urgent_minutes', '20'),
  ('offer_urgent_within_hours',   '3')
on conflict (key) do nothing;

alter table visits
  add column if not exists eta_at       timestamptz,
  add column if not exists door_code    text not null default lpad((1000 + floor(random() * 9000))::int::text, 4, '0'),
  add column if not exists late_notices int not null default 0,
  add column if not exists problem_kind text,
  add column if not exists problem_at   timestamptz;

create or replace function new_door_code() returns trigger language plpgsql as $$
begin
  if new.nurse_id is distinct from old.nurse_id then
    new.door_code := lpad((1000 + floor(random() * 9000))::int::text, 4, '0');
    new.eta_at := null; new.late_notices := 0; new.problem_kind := null; new.problem_at := null;
  end if;
  return new;
end $$;
drop trigger if exists visits_door_code on visits;
create trigger visits_door_code before update of nurse_id on visits for each row execute function new_door_code();

create or replace function km_between(a_lat double precision, a_lng double precision, b_lat double precision, b_lng double precision)
returns numeric language sql immutable as $$
  select round((111.0 * sqrt(power(a_lat - b_lat, 2) + power((a_lng - b_lng) * cos(radians(b_lat)), 2)))::numeric, 1)
$$;
-- city roads: 1.4 x the straight line at 22 km/h, plus 5 minutes to get out and park
create or replace function travel_minutes(p_km numeric) returns int language sql immutable as $$
  select least(150, greatest(5, round(p_km * 1.4 / 22 * 60 + 5)))::int
$$;
create or replace function cairo_clock(p_at timestamptz) returns text language sql stable as $$
  select to_char(p_at at time zone 'Africa/Cairo', 'FMHH12:MI')
      || case when extract(hour from p_at at time zone 'Africa/Cairo') < 12 then ' ص' else ' م' end
$$;

-- ---------- Steps ----------
create or replace function nurse_step(p_visit uuid, p_step visit_event_type, p_lat double precision default null, p_lng double precision default null, p_photo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v visits; pt patients; meters numeric; limit_m numeric; next_status visit_status; late int; v_eta timestamptz; v_note text;
begin
  select * into v from visits where id = p_visit for update;
  if v.nurse_id is null or v.nurse_id is distinct from current_nurse_id() then raise exception 'الزيارة دي مش بتاعتك'; end if;
  next_status := case p_step when 'on_the_way' then 'on_the_way' when 'arrived' then 'arrived' when 'started' then 'started' else null end;
  if next_status is null then raise exception 'خطوة مش معروفة'; end if;
  if (p_step = 'on_the_way' and v.status not in ('confirmed', 'scheduled'))
     or (p_step = 'arrived' and v.status <> 'on_the_way')
     or (p_step = 'started' and v.status <> 'arrived') then
    raise exception 'الخطوة دي مش في ترتيبها (الزيارة دلوقتي: %)', v.status;
  end if;
  if p_photo is not null and p_photo not like (auth.uid()::text || '/%') then
    raise exception 'صورة مش صحيحة';
  end if;
  select p.* into pt from patients p join requests r on r.patient_id = p.id where r.id = v.request_id;

  if p_step = 'on_the_way' and p_lat is not null and pt.lat is not null then
    v_eta := now() + make_interval(mins => travel_minutes(km_between(p_lat, p_lng, pt.lat, pt.lng)));
    v_note := cairo_clock(v_eta);
  end if;

  if p_step = 'arrived' then
    limit_m := coalesce((select (value #>> '{}')::numeric from settings where key = 'geofence_meters'), 200);
    if p_lat is null and p_photo is null then
      raise exception 'محتاجين مكانك أو صورة الباب عشان نسجل الوصول';
    end if;
    if p_lat is not null and pt.lat is not null then
      meters := 111000.0 * sqrt(power(p_lat - pt.lat, 2) + power((p_lng - pt.lng) * cos(radians(pt.lat)), 2));
      if meters > limit_m and p_photo is null then
        raise exception 'انت على بعد % متر من العنوان', round(meters);
      end if;
    elsif p_lat is not null and pt.lat is null then
      update patients set lat = p_lat, lng = p_lng where id = pt.id;   -- learn the address location
    end if;
    late := greatest(0, extract(epoch from (now() - v.starts_at)) / 60)::int;
    update visits set late_minutes = nullif(late, 0) where id = p_visit;
  end if;

  update visits set status = next_status, problem_kind = null, problem_at = null,
                    eta_at = case when p_step = 'on_the_way' then v_eta else eta_at end
    where id = p_visit;
  update requests set status = 'in_progress' where id = v.request_id and status = 'confirmed';
  insert into visit_events (visit_id, request_id, type, actor_id, lat, lng, photo_path, note)
    values (p_visit, v.request_id, p_step, auth.uid(), p_lat, p_lng, p_photo, v_note);
end $$;

-- "I'll be late": the family sees the new time
create or replace function visit_late(p_visit uuid, p_minutes int) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare v visits; v_eta timestamptz;
begin
  select * into v from visits where id = p_visit for update;
  if v.nurse_id is null or v.nurse_id is distinct from current_nurse_id() then raise exception 'الزيارة دي مش بتاعتك'; end if;
  if v.status not in ('confirmed', 'scheduled', 'on_the_way') then raise exception 'التأخير بيتسجل قبل الوصول بس'; end if;
  if p_minutes is null or p_minutes not between 5 and 120 then raise exception 'اختار مدة من 5 لـ 120 دقيقة'; end if;
  if v.late_notices >= 3 then raise exception 'بلّغت عن التأخير 3 مرات. كلم الإدارة عشان نتصرف مع الأسرة'; end if;
  v_eta := greatest(coalesce(v.eta_at, v.starts_at), now()) + make_interval(mins => p_minutes);
  update visits set eta_at = v_eta, late_notices = late_notices + 1 where id = p_visit;
  insert into visit_events (visit_id, request_id, type, actor_id, note)
    values (p_visit, v.request_id, 'nurse_late', auth.uid(), cairo_clock(v_eta));
  return v_eta;
end $$;

-- "I have a problem": management handles it with the family; the nurse never gets the family's number
create or replace function visit_problem(p_visit uuid, p_kind text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v visits; label text;
begin
  select * into v from visits where id = p_visit for update;
  if v.nurse_id is null or v.nurse_id is distinct from current_nurse_id() then raise exception 'الزيارة دي مش بتاعتك'; end if;
  label := case p_kind when 'address' then 'مش لاقي العنوان' when 'no_answer' then 'محدش بيفتح أو بيرد'
                       when 'cannot_go' then 'مش هقدر أروح الزيارة' when 'other' then 'مشكلة تانية' end;
  if label is null then raise exception 'اختار نوع المشكلة'; end if;
  if v.status not in ('confirmed', 'scheduled', 'on_the_way', 'arrived') then raise exception 'الزيارة بدأت. لو فيه خطر استخدم زرار الطوارئ'; end if;
  if v.problem_kind = p_kind and v.problem_at > now() - interval '5 minutes' then
    raise exception 'الإدارة اتبلغت بالمشكلة دي من شوية وهتكلمك';
  end if;
  update visits set problem_kind = p_kind, problem_at = now() where id = p_visit;
  insert into visit_events (visit_id, request_id, type, actor_id, note)
    values (p_visit, v.request_id, 'nurse_problem', auth.uid(), label || coalesce(': ' || left(nullif(trim(p_note), ''), 300), ''));
end $$;
revoke all on function visit_late(uuid, int), visit_problem(uuid, text, text) from public, anon;
grant execute on function visit_late(uuid, int), visit_problem(uuid, text, text) to authenticated;

-- ---------- Offers ----------
create or replace function offer_minutes(p_request uuid) returns int
language sql stable security definer set search_path = public as $$
  select case when r.urgent or r.scheduled_at < now() + make_interval(hours => setting_int('offer_urgent_within_hours', 3))
              then setting_int('offer_expire_urgent_minutes', 20)
              else setting_int('offer_expire_after_minutes', 60) end
  from requests r where r.id = p_request
$$;
revoke all on function offer_minutes(uuid) from public, anon;

do $$
declare src text; f text;
begin
  foreach f in array array['public.send_offer(uuid,uuid,text)', 'public.auto_dispatch(uuid)'] loop
    src := pg_get_functiondef(f::regprocedure);
    src := replace(src, 'setting_int(''offer_expire_after_minutes'', 60)', 'offer_minutes(p_request)');
    if position('offer_minutes(p_request)' in src) = 0 then raise exception '%: anchor not found', f; end if;
    if f like '%auto_dispatch%' and position('nurse_busy' in src) = 0 then
      -- a nurse who already has a visit at that time is not asked
      src := replace(src, 'where s.available and',
        'where s.available and (select nurse_busy(n.id, rq.scheduled_at, rq.scheduled_at + make_interval(mins => (sv.hours * 60)::int))
             from requests rq join services sv on sv.id = rq.service_id where rq.id = p_request) is null and');
      if position('nurse_busy' in src) = 0 then raise exception 'auto_dispatch: anchor not found'; end if;
    end if;
    execute src;
  end loop;
end $$;

-- Next round, only for requests the system sent by itself and only while the time has not passed
create or replace function dispatch_next(p_request uuid) returns int
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from requests where id = p_request and status = 'new' and scheduled_at > now()) then return 0; end if;
  return auto_dispatch(p_request);
end $$;
revoke all on function dispatch_next(uuid) from public, anon, authenticated;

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
    if not others then
      update requests set status = 'new' where id = o.request_id and status = 'offered';
      if o.sent_by is null then others := dispatch_next(o.request_id) > 0; end if;
    end if;
    insert into visit_events (request_id, offer_id, type, actor_id, note)
    values (o.request_id, o.id, 'nurse_declined', auth.uid(), coalesce(p_note, case when others then 'others_pending' end));
  end if;
end $$;
revoke all on function apply_offer_reply(uuid, boolean, text) from public, anon, authenticated;

create or replace function run_offer_timers() returns void
language plpgsql security definer set search_path = public as $$
declare o record;
begin
  -- WhatsApp reminder: after 30 minutes, or half way when the window is shorter
  for o in
    select * from offers
    where status = 'sent' and whatsapp_sent_at is null and expires_at > now()
      and sent_at <= now() - least(make_interval(mins => setting_int('offer_whatsapp_after_minutes', 30)), (expires_at - sent_at) / 2)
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
      if o.sent_by is null and dispatch_next(o.request_id) > 0 then continue; end if;   -- the next nurses were asked
      insert into visit_events (request_id, offer_id, type) values (o.request_id, o.id, 'offer_expired');
    end if;
  end loop;
end $$;
revoke all on function run_offer_timers() from public, anon, authenticated;

-- ---------- What the nurse sees ----------
drop function if exists my_offers();
create function my_offers()
returns table (offer_id uuid, status offer_status, request_code integer, service text, service_kind service_kind, hours numeric,
               scheduled_at timestamptz, zone text, amount numeric, note text, urgent boolean, sent_at timestamptz, expires_at timestamptz,
               sessions smallint, every_days smallint, package text,
               district text, distance_km numeric, age smallint, gender text, diagnosis text,
               price_confirmed boolean, deposit_ok boolean)
language sql stable security definer set search_path = public as $$
  select o.id, o.status, r.code, s.name_ar, s.kind, s.hours,
         r.scheduled_at, z.name_ar, r.nurse_amount, r.admin_note, r.urgent,
         o.sent_at, o.expires_at, r.sessions, r.every_days, pk.name_ar,
         p.district, km_between(n.home_lat, n.home_lng, p.lat, p.lng), p.age, p.gender, p.diagnosis,
         r.price_confirmed_at is not null,
         not setting_bool('payment_required', true) or coalesce(r.deposit_due, 0) <= r.paid_amount or r.payment_status = 'waived'
  from offers o
  join nurses n on n.id = o.nurse_id
  join requests r on r.id = o.request_id
  join services s on s.id = r.service_id
  join patients p on p.id = r.patient_id
  left join zones z on z.id = p.zone_id
  left join packages pk on pk.id = r.package_id
  where o.nurse_id = current_nurse_id()
    and o.status in ('sent', 'accepted')
    and r.status in ('offered', 'nurse_accepted')
    and (o.status <> 'sent' or o.expires_at is null or o.expires_at > now())
  order by r.scheduled_at
$$;
revoke all on function my_offers() from public, anon;
grant execute on function my_offers() to authenticated;

alter function my_visits(boolean) rename to my_visits_base;
revoke all on function my_visits_base(boolean) from public, anon, authenticated;
create function my_visits(p_include_recent boolean default false)
returns table (
  visit_id uuid, status visit_status, request_code int, service text, service_kind service_kind,
  starts_at timestamptz, ends_at timestamptz, patient_name text, age smallint, gender text,
  diagnosis text, allergies text, address text, lat double precision, lng double precision, zone text,
  amount numeric, note text, late_minutes int, customer_left numeric, cash_collected numeric,
  session_no smallint, sessions smallint,
  district text, distance_km numeric, leave_at timestamptz, eta_at timestamptz, door_code text, late_notices int,
  problem_kind text, problem_at timestamptz)
language sql stable security definer set search_path = public as $$
  select b.*, p.district, d.km, b.starts_at - make_interval(mins => travel_minutes(d.km) + 10),
         v.eta_at, v.door_code, v.late_notices, v.problem_kind, v.problem_at
  from my_visits_base(p_include_recent) b
  join visits v on v.id = b.visit_id
  join requests r on r.id = v.request_id
  join patients p on p.id = r.patient_id
  join nurses n on n.id = v.nurse_id
  cross join lateral (select km_between(n.home_lat, n.home_lng, p.lat, p.lng) as km) d
  order by b.starts_at
$$;
revoke all on function my_visits(boolean) from public, anon;
grant execute on function my_visits(boolean) to authenticated;

-- ---------- What the family sees ----------
create or replace function public_track(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t jsonb; r requests; cur visits; n nurses; ev jsonb; live boolean;
begin
  t := public_track_full(p_token);
  if t is null then return null; end if;
  select * into r from requests where track_token = p_token;
  -- the session that matters now: the one under way, else the next one, else the last one done
  select * into cur from visits where request_id = r.id and status not in ('cancelled', 'no_show')
    order by case when status in ('on_the_way', 'arrived', 'started', 'handed_over') then 0
                  when status in ('confirmed', 'scheduled') then 1 else 2 end,
             case when status in ('confirmed', 'scheduled') then starts_at end,
             starts_at desc
    limit 1;
  if r.status in ('confirmed', 'in_progress', 'completed') then select * into n from nurses where id = cur.nurse_id; end if;
  select coalesce(jsonb_object_agg(x.type, to_char(x.at at time zone 'Africa/Cairo', 'HH24:MI')), '{}') into ev
    from (select distinct on (type) type::text as type, at from visit_events
          where request_id = r.id
            and ((type::text in ('on_the_way', 'arrived', 'started', 'completed') and visit_id = cur.id)
                 or type::text in ('admin_confirmed', 'price_set', 'nurse_accepted'))
          order by type, at desc) x;
  live := cur.status in ('confirmed', 'scheduled', 'on_the_way', 'arrived') and r.status <> 'cancelled';
  return t || jsonb_build_object(
    'price_confirmed', r.price_confirmed_at is not null, 'price_note', r.price_note, 'estimate', r.estimate_total,
    'nurse', case when n.id is null then null else jsonb_build_object(
               'name', split_part(n.full_name, ' ', 1), 'gender', n.gender, 'rating', n.rating_avg,
               'category', n.category, 'avatar', n.avatar_path) end,
    'visit_status', cur.status, 'visit_at', cur.starts_at, 'session_no', cur.session_no, 'steps', ev,
    'received_at', r.created_at,
    'nurse_found', r.status not in ('new', 'offered', 'cancelled'),
    'eta_at', case when live and cur.status <> 'arrived' then cur.eta_at end,
    'late', live and cur.status <> 'arrived' and cur.late_notices > 0,
    'door_code', case when live and n.id is not null then cur.door_code end);
end $$;
grant execute on function public_track(uuid) to anon, authenticated;
