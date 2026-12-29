-- =========================================================
-- 087: a schedule that says exactly when, for the nurse's own services, and a reason when families do not see someone
--
-- 1. Besides the three periods, a nurse can write their own times, like 16:30 to 19:00. A 12 hour shift can be day only or night only.
-- 2. Nurses are shown and asked for nursing services, assistants for assistant services, and each can switch off a service they do not do.
--    Management can still send any request by hand to whoever is allowed to do it.
-- 3. The night period of a day covers the hours after midnight too: a visit at 2 on Tuesday belongs to Monday night.
-- 4. A nurse hidden from families is told why, and so is management. Before, an expired licence hid them in silence.
-- 5. When nobody is free at the family's time, they see the nearest times when someone is.
-- 6. Nurses change their days through checked functions only, not by writing to the table.
-- =========================================================

create or replace function pg_temp.patch(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare src text := pg_get_functiondef(p_fn);
begin
  if position(p_from in src) = 0 then raise exception '%: anchor not found: %', p_fn, left(p_from, 60); end if;
  execute replace(src, p_from, p_to);
end $$;

-- ---------- 1. Their own times ----------
-- each one is HH:MM-HH:MM. An end that is not after the start means the next morning
create or replace function times_ok(p text[]) returns boolean language sql immutable as $$
  select cardinality(p) <= 4 and coalesce(bool_and(x ~ '^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$' and left(x, 5) <> right(x, 5)), true) from unnest(p) x
$$;

alter table availability
  add column if not exists custom text[] not null default '{}',
  add column if not exists shift_12_part text not null default 'any';
alter table availability_weekly
  add column if not exists custom text[] not null default '{}',
  add column if not exists shift_12_part text not null default 'any';
alter table availability drop constraint if exists availability_custom_ok, drop constraint if exists availability_part_ok;
alter table availability add constraint availability_custom_ok check (times_ok(custom) and (quick or cardinality(custom) = 0)),
  add constraint availability_part_ok check (shift_12_part in ('any', 'day', 'night'));
alter table availability_weekly drop constraint if exists weekly_custom_ok, drop constraint if exists weekly_part_ok;
alter table availability_weekly add constraint weekly_custom_ok check (times_ok(custom)),
  add constraint weekly_part_ok check (shift_12_part in ('any', 'day', 'night'));

-- the one place that decides if a schedule covers a visit. Families, automatic sending and management all ask it
create or replace function avail_fits(p_nurse uuid, p_kind text, p_at timestamptz, p_hours numeric) returns boolean
language sql stable security definer set search_path = public as $$
  with t as (select x as at, x::date as d, extract(hour from x)::int as h from (select p_at at time zone 'Africa/Cairo' as x) y)
  select exists (
    select 1 from t join availability a on a.nurse_id = p_nurse and a.day between t.d - 1 and t.d
    where case p_kind
      when 'shift_12' then a.day = t.d and a.shift_12 and (a.shift_12_part = 'any' or a.shift_12_part = case when t.h between 5 and 16 then 'day' else 'night' end)
      when 'shift_24' then a.day = t.d and a.shift_24
      else a.quick and (
        -- before 8 in the morning it is still the night of the day before
        (a.day = case when t.h < 8 then t.d - 1 else t.d end
          and ((cardinality(a.quick_slots) = 0 and cardinality(a.custom) = 0)
            or case when t.h between 8 and 13 then 'morning'::time_slot when t.h between 14 and 21 then 'evening'::time_slot else 'night'::time_slot end = any(a.quick_slots)))
        -- in their own times the whole visit has to fit
        or exists (select 1 from unnest(a.custom) c
          where t.at >= a.day + left(c, 5)::time
            and t.at + make_interval(mins => (p_hours * 60)::int) <= a.day + right(c, 5)::time + case when right(c, 5) <= left(c, 5) then interval '1 day' else interval '0' end))
    end)
$$;

create or replace function check_times(p_custom text[]) returns void language plpgsql immutable as $$
begin
  if cardinality(coalesce(p_custom, '{}')) > 4 then raise exception 'أقصى حاجة 4 أوقات في اليوم'; end if;
  if not times_ok(coalesce(p_custom, '{}')) then raise exception 'راجع الوقت: لازم يكون من ساعة لساعة مختلفة'; end if;
end $$;

-- these days exactly as given. Nothing chosen = not free
create or replace function save_my_days(p_days date[], p_slots time_slot[] default '{}', p_custom text[] default '{}',
  p_shift_12 boolean default false, p_shift_24 boolean default false, p_part text default 'any') returns int
language plpgsql security definer set search_path = public as $$
declare nid uuid := current_nurse_id(); today date := (now() at time zone 'Africa/Cairo')::date; k int;
        slots time_slot[] := coalesce(p_slots, '{}'); own text[] := coalesce(p_custom, '{}'); is_quick boolean;
begin
  if nid is null then raise exception 'الحساب ده مش حساب ممرض'; end if;
  if cardinality(coalesce(p_days, '{}')) = 0 then raise exception 'اختار يوم واحد على الأقل'; end if;
  if cardinality(p_days) > 70 or exists (select 1 from unnest(p_days) d where d is null or d < today or d > availability_horizon()) then
    raise exception 'الأيام لازم تكون من النهارده لحد آخر الشهر الجاي';
  end if;
  perform check_times(own);
  is_quick := cardinality(slots) > 0 or cardinality(own) > 0;
  if not is_quick and not coalesce(p_shift_12, false) and not coalesce(p_shift_24, false) then
    delete from availability where nurse_id = nid and day = any(p_days);
  else
    insert into availability (nurse_id, day, quick, quick_slots, custom, shift_12, shift_24, shift_12_part)
      select distinct nid, d, is_quick, slots, own, coalesce(p_shift_12, false), coalesce(p_shift_24, false), coalesce(p_part, 'any') from unnest(p_days) d
    on conflict (nurse_id, day) do update set quick = excluded.quick, quick_slots = excluded.quick_slots, custom = excluded.custom,
      shift_12 = excluded.shift_12, shift_24 = excluded.shift_24, shift_12_part = excluded.shift_12_part, submitted_at = now();
  end if;
  get diagnostics k = row_count;
  return k;
end $$;

drop function save_my_weekly(smallint[], time_slot[], boolean, boolean);
create function save_my_weekly(p_days smallint[], p_slots time_slot[], p_shift_12 boolean, p_shift_24 boolean, p_custom text[] default '{}', p_part text default 'any') returns int
language plpgsql security definer set search_path = public as $$
declare nid uuid := current_nurse_id(); today date := (now() at time zone 'Africa/Cairo')::date; last date := availability_horizon(); days date[];
begin
  if nid is null then raise exception 'الحساب ده مش حساب ممرض'; end if;
  if cardinality(coalesce(p_days, '{}')) = 0 then raise exception 'اختار يوم واحد على الأقل'; end if;
  perform check_times(p_custom);
  if cardinality(coalesce(p_slots, '{}')) = 0 and cardinality(coalesce(p_custom, '{}')) = 0 and not coalesce(p_shift_12, false) and not coalesce(p_shift_24, false) then
    delete from availability_weekly where nurse_id = nid and weekday = any(p_days);
    return 0;
  end if;
  insert into availability_weekly (nurse_id, weekday, quick_slots, custom, shift_12, shift_24, shift_12_part, filled_until)
    select distinct nid, d, coalesce(p_slots, '{}'), coalesce(p_custom, '{}'), coalesce(p_shift_12, false), coalesce(p_shift_24, false), coalesce(p_part, 'any'), last from unnest(p_days) d
  on conflict (nurse_id, weekday) do update set quick_slots = excluded.quick_slots, custom = excluded.custom, shift_12 = excluded.shift_12, shift_24 = excluded.shift_24,
    shift_12_part = excluded.shift_12_part, filled_until = excluded.filled_until;
  select array_agg(g::date) into days from generate_series(today, last, interval '1 day') g where cairo_weekday(g::date) = any(p_days);
  if days is null then return 0; end if;
  return save_my_days(days, p_slots, p_custom, p_shift_12, p_shift_24, p_part);
end $$;

create or replace function roll_weekly() returns int language plpgsql security definer set search_path = public as $$
declare last date := availability_horizon(); k int;
begin
  insert into availability (nurse_id, day, quick, quick_slots, custom, shift_12, shift_24, shift_12_part)
    select w.nurse_id, g::date, cardinality(w.quick_slots) > 0 or cardinality(w.custom) > 0, w.quick_slots, w.custom, w.shift_12, w.shift_24, w.shift_12_part
    from availability_weekly w, generate_series(w.filled_until + 1, last, interval '1 day') g
    where cairo_weekday(g::date) = w.weekday
  on conflict (nurse_id, day) do nothing;
  get diagnostics k = row_count;
  update availability_weekly set filled_until = last where filled_until < last;
  return k;
end $$;

-- a nurse reads their own days and writes them through the functions above
drop policy if exists nurse_avail on availability;
create policy nurse_avail on availability for select to authenticated using (nurse_id = current_nurse_id());

-- ---------- 2. Their own services ----------
alter table nurse_presence add column if not exists services_off smallint[] not null default '{}';

create or replace function does_service(p_nurse uuid, p_service smallint) returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from nurses n join services s on s.id = p_service left join nurse_presence pr on pr.nurse_id = n.id
    where n.id = p_nurse and s.active
      and case n.category when 'specialist' then s.category in ('specialist', 'technician') else s.category = n.category end
      and p_service <> all(coalesce(pr.services_off, '{}')))
$$;

create or replace function set_my_services(p_off smallint[]) returns void language plpgsql security definer set search_path = public as $$
declare nid uuid := current_nurse_id(); off smallint[];
begin
  if nid is null then raise exception 'الحساب ده مش حساب ممرض'; end if;
  select coalesce(array_agg(id order by id), '{}') into off from services where id = any(coalesce(p_off, '{}'));
  insert into nurse_presence (nurse_id, services_off) values (nid, off) on conflict (nurse_id) do update set services_off = excluded.services_off;
  if not exists (select 1 from services s where does_service(nid, s.id)) then raise exception 'سيب خدمة واحدة على الأقل'; end if;
end $$;

-- ---------- 3. Who is free ----------
create or replace function open_providers(p_service smallint, p_zone smallint, p_at timestamptz, p_sessions int default 1, p_every int default 1,
  p_district text default null, p_lat double precision default null, p_lng double precision default null)
returns table (nurse_id uuid, online boolean, days int, near boolean, score numeric)
language sql stable security definer set search_path = public as $$
  with s as (select * from services where id = p_service and active),
  -- a rounded point: asking from many places must not lead to a nurse's home
  pt as (select round(p_lat::numeric, 2)::float8 as lat, round(p_lng::numeric, 2)::float8 as lng),
  ses as (
    select i, x as st, x + make_interval(mins => (s.hours * 60)::int) as en
    from s, generate_series(0, greatest(least(coalesce(p_sessions, 1), 31), 1) - 1) i,
      lateral (select p_at + make_interval(days => i * greatest(coalesce(p_every, 1), 1)) as x) y
  ), c as materialized (
    -- the schedule first: it leaves out most people before the longer checks
    select n.*, s.kind, s.hours, coalesce(pr.online_until > now(), false) and s.kind = 'quick' and soon(p_at) as online,
           schedule_fresh(n.id) and avail_fits(n.id, s.kind::text, p_at, s.hours) as first_day,
           coalesce(km_between(n.home_lat, n.home_lng, pt.lat, pt.lng),
                    case when lower(trim(n.home_district)) = lower(trim(p_district)) then 2 end) as km
    from s cross join pt join nurses n on n.status = 'approved' and p_zone = any(n.zone_ids) and n.contract_accepted_at is not null
    left join nurse_presence pr on pr.nurse_id = n.id
  ), f as (
    select c.*, (select count(*)::int from ses where avail_fits(c.id, c.kind::text, ses.st, c.hours)) as days
    from c where (c.online or c.first_day) and does_service(c.id, p_service) and nurse_can_take(c.id, p_service) and license_ok(c.id, p_at)
  )
  select f.id, f.online, greatest(f.days, 1), coalesce(f.km < 6, false),
         (case when f.online then 1000 else 0 end + f.days * 40 + least(f.points, 200) + coalesce(f.rating_avg, 4) * 20 - coalesce(f.km, 8) * 5
          + case when f.avatar_path is not null then 40 else 0 end
          + case when exists (select 1 from nurse_documents d where d.nurse_id = f.id and d.kind = 'experience' and d.verified) then 40 else 0 end)::numeric
  from f
  where not exists (select 1 from ses where nurse_busy(f.id, ses.st, ses.en) is not null)
    -- said yes to another family and waiting for it to be confirmed
    and not exists (select 1 from offers o join requests r on r.id = o.request_id join services sv on sv.id = r.service_id,
          generate_series(0, greatest(coalesce(r.sessions, 1), 1) - 1) j, ses
        where o.nurse_id = f.id and o.status = 'accepted' and r.status = 'nurse_accepted'
          and r.scheduled_at + make_interval(days => j * greatest(r.every_days, 1)) < ses.en
          and r.scheduled_at + make_interval(days => j * greatest(r.every_days, 1), mins => (sv.hours * 60)::int) > ses.st)
$$;

-- the same rule for the list management sees and for automatic sending
select pg_temp.patch('suggest_nurses_internal(uuid, integer)', $a$select rq.id, s.kind,$a$, $a$select rq.id, rq.scheduled_at, s.hours, s.kind,$a$);
do $do$
declare fn regprocedure := 'suggest_nurses_internal(uuid, integer)'; src text := pg_get_functiondef(fn); a int; b int;
begin
  a := position('coalesce(case r.kind' in src); b := position('or (r.kind = ''quick'' and soon(' in src);
  if a = 0 or b < a then raise exception 'suggest_nurses_internal: availability rule not found'; end if;
  src := left(src, a - 1) || 'avail_fits(n.id, r.kind::text, r.scheduled_at, r.hours)
             ' || substr(src, b);
  if position('    left join availability a on a.nurse_id = n.id and a.day = slot.d' || chr(10) in src) = 0 then raise exception 'suggest_nurses_internal: join not found'; end if;
  src := replace(src, '    left join availability a on a.nurse_id = n.id and a.day = slot.d' || chr(10), '');
  execute src;
end $do$;
select pg_temp.patch('auto_dispatch(uuid)', $a$where s.available and$a$, $a$where s.available and does_service(n.id, q.service_id) and$a$);

-- ---------- 4. Why somebody is not shown ----------
create or replace function provider_hidden(p_nurse uuid) returns text[] language sql stable security definer set search_path = public as $$
  select array_remove(array[
    case when n.docs_status <> 'approved' then 'docs' end,
    case when n.contract_accepted_at is null then 'contract' end,
    case when not license_ok(n.id) then 'license' end,
    case when nurse_paused(n.id) then 'paused' end,
    case when not exists (select 1 from zones z where z.active and z.id = any(n.zone_ids)) then 'zones' end,
    case when not w.any_day then 'empty' when not schedule_fresh(n.id) then 'stale' end], null)
  from nurses n cross join lateral (select exists (select 1 from availability a, (select (now() at time zone 'Africa/Cairo')::date as d) t
    where a.nurse_id = n.id and a.day between t.d and t.d + 6 and (a.quick or a.shift_12 or a.shift_24)) as any_day) w
  where n.id = p_nurse
$$;

create or replace function providers_hidden() returns table (nurse_id uuid, reasons text[], license_expires_on date)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Only management'; end if;
  return query select n.id, provider_hidden(n.id), n.license_expires_on from nurses n where n.status = 'approved';
end $$;

select pg_temp.patch('my_presence()', $a$'quick_slots', w.quick_slots,$a$, $a$'quick_slots', w.quick_slots, 'custom', w.custom, 'shift_12_part', w.shift_12_part,$a$);
select pg_temp.patch('my_presence()', $a$'years', n.experience_years,$a$, $a$'years', n.experience_years,
    'hidden', provider_hidden(n.id), 'license_expires_on', n.license_expires_on,
    'services', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name_ar, 'kind', s.kind, 'hours', s.hours, 'on', s.id <> all(coalesce(pr.services_off, '{}'))) order by s.kind, s.id)
                          from services s where s.active and case n.category when 'specialist' then s.category in ('specialist', 'technician') else s.category = n.category end), '[]'),$a$);

-- ---------- 5. The nearest times with somebody free ----------
create or replace function public_next_times(p_service smallint, p_zone smallint, p_at timestamptz, p_package smallint default null)
returns timestamptz[] language plpgsql security definer set search_path = public as $$
declare pk packages; s services; x timestamptz; res timestamptz[] := '{}'; today date := (now() at time zone 'Africa/Cairo')::date;
begin
  perform limit_public_form('providers', 60, 300);
  if p_at is null or p_at < now() - interval '1 day' or p_at > now() + interval '60 days' then return res; end if;
  if p_package is not null then select * into pk from packages where id = p_package and active; end if;
  select * into s from services where id = coalesce(pk.service_id, p_service) and active;
  if s.id is null then return res; end if;
  for x in
    select distinct on (abs(extract(epoch from y.at - p_at)), y.at) y.at from (
      select (g::date + make_time(h, 0, 0)) at time zone 'Africa/Cairo' as at
        from generate_series(greatest(today, (p_at at time zone 'Africa/Cairo')::date - 2), greatest(today, (p_at at time zone 'Africa/Cairo')::date - 2) + 7, interval '1 day') g,
             unnest(case when s.kind = 'quick' then array[8, 10, 12, 14, 16, 18, 20, 22] else array[8, 20] end) h
      union
      select (a.day + left(c, 5)::time) at time zone 'Africa/Cairo' from availability a, unnest(a.custom) c
        where s.kind = 'quick' and a.day between today and today + 7
    ) y where y.at > now() + interval '1 hour' order by abs(extract(epoch from y.at - p_at)), y.at limit 80
  loop
    if exists (select 1 from open_providers(s.id, p_zone, x, coalesce(pk.sessions, 1), coalesce(pk.every_days, 1))) then res := res || x; end if;
    exit when cardinality(res) >= 4;
  end loop;
  return (select coalesce(array_agg(t order by t), '{}') from unnest(res) t);
end $$;

-- ---------- 6. Who may call what ----------
revoke all on function times_ok(text[]), check_times(text[]), avail_fits(uuid, text, timestamptz, numeric), does_service(uuid, smallint), provider_hidden(uuid) from public, anon, authenticated;
grant execute on function times_ok(text[]) to authenticated, service_role;      -- the table's own check runs as whoever writes
revoke all on function save_my_days(date[], time_slot[], text[], boolean, boolean, text), save_my_weekly(smallint[], time_slot[], boolean, boolean, text[], text),
  set_my_services(smallint[]), providers_hidden() from public, anon;
grant execute on function save_my_days(date[], time_slot[], text[], boolean, boolean, text), save_my_weekly(smallint[], time_slot[], boolean, boolean, text[], text),
  set_my_services(smallint[]), providers_hidden() to authenticated;
revoke all on function public_next_times(smallint, smallint, timestamptz, smallint) from public;
grant execute on function public_next_times(smallint, smallint, timestamptz, smallint) to anon, authenticated, service_role;
