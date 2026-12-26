-- =========================================================
-- 078: the family chooses their provider from the ones who are really available
--
-- 1. Before booking, and from the tracking page until someone accepts, the family sees who is free at their time
--    and picks one. That person alone is asked first.
-- 2. If the chosen one says no or does not answer, the family is told and can pick again. Unless they asked for that
--    person only, the nearest others are asked meanwhile, as before.
-- 3. Only a confirmed schedule is shown to families: one tap a week keeps it, and it drops off when it is not confirmed.
--    A fixed weekly schedule fills the coming days by itself.
-- 4. "Free now" is a switch for urgent visits. It turns itself off when the time is up, or after a request left unanswered.
-- 5. An experience certificate counts towards a complete profile. The years show to families only after management checks it.
--
-- What a visitor can read about a provider: first name and an initial, photo, category, rating, finished visits, checked years
-- of experience, one published review, and "near you" worked out from a rounded point, never a distance.
-- =========================================================

create or replace function pg_temp.patch(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare src text := pg_get_functiondef(p_fn);
begin
  if position(p_from in src) = 0 then raise exception '%: anchor not found: %', p_fn, left(p_from, 60); end if;
  execute replace(src, p_from, p_to);
end $$;

alter type visit_event_type add value if not exists 'choice_declined';

insert into settings (key, value) values
  ('availability_fresh_days', '7'),     -- a schedule not confirmed for this long is hidden from families
  ('online_hours_max', '12')
on conflict (key) do nothing;

alter table requests
  add column if not exists chosen_nurse uuid references nurses(id) on delete set null,
  add column if not exists chosen_at    timestamptz,
  add column if not exists chosen_only  boolean not null default false;
alter table nurses add column if not exists experience_years smallint check (experience_years between 0 and 60);

-- ---------- 1. Keeping the schedule true ----------
-- apart from nurses, so that a switch pressed many times a day does not fill the activity log
create table if not exists nurse_presence (
  nurse_id      uuid primary key references nurses(id) on delete cascade,
  confirmed_at  timestamptz,          -- the schedule was last confirmed or changed by the nurse
  online_until  timestamptz,          -- free now for an urgent visit, until
  online_warned boolean not null default false,
  reminded_at   timestamptz,
  reminded_kind text
);
alter table nurse_presence enable row level security;
drop policy if exists presence_staff on nurse_presence;
create policy presence_staff on nurse_presence for select to authenticated using (is_staff());
revoke all on nurse_presence from public, anon, authenticated;
grant select on nurse_presence to authenticated;
grant all on nurse_presence to service_role;

create table if not exists availability_weekly (
  nurse_id     uuid not null references nurses(id) on delete cascade,
  weekday      smallint not null check (weekday between 0 and 6),        -- 0 = Saturday
  quick_slots  time_slot[] not null default '{}',
  shift_12     boolean not null default false,
  shift_24     boolean not null default false,
  filled_until date not null,
  primary key (nurse_id, weekday)
);
alter table availability_weekly enable row level security;
drop policy if exists weekly_read on availability_weekly;
create policy weekly_read on availability_weekly for select to authenticated using (nurse_id = current_nurse_id() or is_staff());
revoke all on availability_weekly from public, anon, authenticated;
grant select on availability_weekly to authenticated;
grant all on availability_weekly to service_role;

-- everyone who has a schedule today starts with a full week before it needs confirming
insert into nurse_presence (nurse_id, confirmed_at)
  select distinct nurse_id, now() from availability where day >= (now() at time zone 'Africa/Cairo')::date
on conflict (nurse_id) do nothing;

-- any change the nurse makes to the days confirms the schedule
create or replace function availability_touched() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if current_nurse_id() is not null then
    insert into nurse_presence (nurse_id, confirmed_at) values (current_nurse_id(), now())
    on conflict (nurse_id) do update set confirmed_at = now(), reminded_kind = null;
  end if;
  return null;
end $$;
revoke all on function availability_touched() from public, anon, authenticated;
drop trigger if exists availability_confirms on availability;
create trigger availability_confirms after insert or update or delete on availability for each statement execute function availability_touched();

create or replace function confirm_my_availability() returns void language plpgsql security definer set search_path = public as $$
begin
  if current_nurse_id() is null then raise exception 'الحساب ده مش حساب ممرض'; end if;
  insert into nurse_presence (nurse_id, confirmed_at) values (current_nurse_id(), now())
  on conflict (nurse_id) do update set confirmed_at = now(), reminded_kind = null;
end $$;

-- hours = 0 turns it off
create or replace function set_my_online(p_hours int) returns timestamptz language plpgsql security definer set search_path = public as $$
declare nid uuid := current_nurse_id(); n nurses; t timestamptz;
begin
  if nid is null then raise exception 'الحساب ده مش حساب ممرض'; end if;
  select * into n from nurses where id = nid;
  if coalesce(p_hours, 0) > 0 then
    if n.status <> 'approved' then raise exception 'حسابك لسه ماتفعّلش، كمّل ورقك الأول'; end if;
    t := now() + make_interval(hours => least(p_hours, setting_int('online_hours_max', 12)));
  end if;
  insert into nurse_presence (nurse_id, online_until) values (nid, t)
  on conflict (nurse_id) do update set online_until = t, online_warned = false;
  return t;
end $$;

-- the same horizon the nurse's calendar shows: the end of next month
create or replace function availability_horizon() returns date language sql stable set search_path = public as $$
  select (date_trunc('month', now() at time zone 'Africa/Cairo') + interval '2 months' - interval '1 day')::date
$$;

create or replace function cairo_weekday(p_day date) returns smallint language sql immutable as $$
  select ((extract(dow from p_day)::int + 1) % 7)::smallint
$$;

-- a fixed schedule for these weekdays. Nothing chosen = these weekdays stop repeating, and the days already filled stay
create or replace function save_my_weekly(p_days smallint[], p_slots time_slot[], p_shift_12 boolean, p_shift_24 boolean) returns int
language plpgsql security definer set search_path = public as $$
declare nid uuid := current_nurse_id(); today date := (now() at time zone 'Africa/Cairo')::date; last date := availability_horizon(); k int;
begin
  if nid is null then raise exception 'الحساب ده مش حساب ممرض'; end if;
  if cardinality(coalesce(p_days, '{}')) = 0 then raise exception 'اختار يوم واحد على الأقل'; end if;
  if cardinality(coalesce(p_slots, '{}')) = 0 and not coalesce(p_shift_12, false) and not coalesce(p_shift_24, false) then
    delete from availability_weekly where nurse_id = nid and weekday = any(p_days);
    return 0;
  end if;
  insert into availability_weekly (nurse_id, weekday, quick_slots, shift_12, shift_24, filled_until)
    select distinct nid, d, coalesce(p_slots, '{}'), coalesce(p_shift_12, false), coalesce(p_shift_24, false), last from unnest(p_days) d
  on conflict (nurse_id, weekday) do update set quick_slots = excluded.quick_slots, shift_12 = excluded.shift_12, shift_24 = excluded.shift_24, filled_until = excluded.filled_until;
  insert into availability (nurse_id, day, quick, quick_slots, shift_12, shift_24)
    select nid, g::date, cardinality(coalesce(p_slots, '{}')) > 0, coalesce(p_slots, '{}'), coalesce(p_shift_12, false), coalesce(p_shift_24, false)
    from generate_series(today, last, interval '1 day') g where cairo_weekday(g::date) = any(p_days)
  on conflict (nurse_id, day) do update set quick = excluded.quick, quick_slots = excluded.quick_slots,
    shift_12 = excluded.shift_12, shift_24 = excluded.shift_24, submitted_at = now();
  get diagnostics k = row_count;
  return k;
end $$;

-- days that opened since the last run. A day the nurse has set by hand, or taken off, is never written over
create or replace function roll_weekly() returns int language plpgsql security definer set search_path = public as $$
declare last date := availability_horizon(); k int;
begin
  insert into availability (nurse_id, day, quick, quick_slots, shift_12, shift_24)
    select w.nurse_id, g::date, cardinality(w.quick_slots) > 0, w.quick_slots, w.shift_12, w.shift_24
    from availability_weekly w, generate_series(w.filled_until + 1, last, interval '1 day') g
    where cairo_weekday(g::date) = w.weekday
  on conflict (nurse_id, day) do nothing;
  get diagnostics k = row_count;
  update availability_weekly set filled_until = last where filled_until < last;
  return k;
end $$;

create or replace function schedule_fresh(p_nurse uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select confirmed_at > now() - make_interval(days => setting_int('availability_fresh_days', 7)) from nurse_presence where nurse_id = p_nurse), false)
$$;

-- ---------- 2. Messages to a nurse that are not about one request ----------
create or replace function nurse_notice(p_nurse uuid, p_event text, p_note text default null) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_url text := (select value #>> '{}' from settings where key = 'n8n_event_url'); n nurses;
begin
  if v_url is null or v_url = '' then return; end if;
  select * into n from nurses where id = p_nurse;
  perform net.http_post(url := v_url,
    body := jsonb_build_object('event', p_event, 'note', p_note, 'at', to_char(now() at time zone 'Africa/Cairo', 'YYYY-MM-DD HH24:MI'),
      'nurse', jsonb_build_object('name', n.full_name, 'phone', n.phone, 'gender', n.gender)),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-qareeb-secret', coalesce(setting_text('n8n_webhook_secret'), '')),
    timeout_milliseconds := 5000);
exception when others then
  raise warning 'nurse_notice failed: %', sqlerrm;
end $$;

-- once a day: confirm before it lapses, it lapsed, or the coming week is empty. The last two repeat weekly, for a month
create or replace function remind_availability() returns int language plpgsql security definer set search_path = public as $$
declare x record; k int := 0; today date := (now() at time zone 'Africa/Cairo')::date; days int := setting_int('availability_fresh_days', 7);
begin
  perform roll_weekly();
  for x in
    select n.id, n.created_at, pr.confirmed_at, pr.reminded_at, pr.reminded_kind,
           case when not exists (select 1 from availability a where a.nurse_id = n.id and a.day between today and today + 6 and (a.quick or a.shift_12 or a.shift_24)) then 'empty'
                when pr.confirmed_at is null or pr.confirmed_at <= now() - make_interval(days => days) then 'lapsed'
                when pr.confirmed_at <= now() - make_interval(days => days - 2) then 'confirm' end as kind
    from nurses n left join nurse_presence pr on pr.nurse_id = n.id
    where n.status = 'approved' and n.docs_status = 'approved' and n.contract_accepted_at is not null
  loop
    if x.kind is null or (x.kind = x.reminded_kind and (x.kind = 'confirm' or x.reminded_at > now() - interval '6 days 12 hours')) then continue; end if;
    if x.kind <> 'confirm' and coalesce(x.confirmed_at, x.created_at) < now() - interval '37 days' then continue; end if;   -- by now it needs a call, not a message
    insert into nurse_presence (nurse_id, reminded_at, reminded_kind) values (x.id, now(), x.kind)
    on conflict (nurse_id) do update set reminded_at = now(), reminded_kind = x.kind;
    perform nurse_notice(x.id, 'availability_' || x.kind);
    k := k + 1;
  end loop;
  return k;
end $$;

-- ten minutes before "free now" ends, unless the nurse is already on a visit
create or replace function warn_online_ending() returns void language plpgsql security definer set search_path = public as $$
declare x record;
begin
  for x in select nurse_id, online_until from nurse_presence
    where online_until > now() and online_until <= now() + interval '10 minutes' and not online_warned for update skip locked
  loop
    update nurse_presence set online_warned = true where nurse_id = x.nurse_id;
    if nurse_busy(x.nurse_id, now(), now() + interval '1 hour') is null then
      perform nurse_notice(x.nurse_id, 'online_ending', to_char(x.online_until at time zone 'Africa/Cairo', 'HH24:MI'));
    end if;
  end loop;
end $$;

select cron.schedule('qareeb-availability-reminders', '0 16 * * *', 'select public.remind_availability();');
select cron.schedule('qareeb-online-ending', '*/5 * * * *', 'select public.warn_online_ending();');

-- ---------- 3. Who is free for this visit ----------
create or replace function soon(p_at timestamptz) returns boolean language sql stable security definer set search_path = public as $$
  select p_at < now() + make_interval(hours => setting_int('offer_urgent_within_hours', 3))
$$;

create or replace function open_providers(p_service smallint, p_zone smallint, p_at timestamptz, p_sessions int default 1, p_every int default 1,
  p_district text default null, p_lat double precision default null, p_lng double precision default null)
returns table (nurse_id uuid, online boolean, days int, near boolean, score numeric)
language sql stable security definer set search_path = public as $$
  with s as (select * from services where id = p_service and active),
  -- a rounded point: asking from many places must not lead to a nurse's home
  pt as (select round(p_lat::numeric, 2)::float8 as lat, round(p_lng::numeric, 2)::float8 as lng),
  ses as (
    select x as st, x + make_interval(mins => (s.hours * 60)::int) as en, (x at time zone 'Africa/Cairo')::date as d,
           case when extract(hour from x at time zone 'Africa/Cairo') between 8 and 13 then 'morning'::time_slot
                when extract(hour from x at time zone 'Africa/Cairo') between 14 and 21 then 'evening'::time_slot else 'night'::time_slot end as slot, i
    from s, generate_series(0, greatest(least(coalesce(p_sessions, 1), 31), 1) - 1) i,
      lateral (select p_at + make_interval(days => i * greatest(coalesce(p_every, 1), 1)) as x) y
  ), c as (
    select n.*, s.kind, coalesce(pr.online_until > now(), false) and s.kind = 'quick' and soon(p_at) as online,
           (select count(*)::int from ses join availability a on a.nurse_id = n.id and a.day = ses.d
              where case s.kind when 'quick' then a.quick and (ses.slot = any(a.quick_slots) or cardinality(a.quick_slots) = 0)
                                when 'shift_12' then a.shift_12 when 'shift_24' then a.shift_24 else false end) as days,
           exists (select 1 from ses join availability a on a.nurse_id = n.id and a.day = ses.d and ses.i = 0
              where case s.kind when 'quick' then a.quick and (ses.slot = any(a.quick_slots) or cardinality(a.quick_slots) = 0)
                                when 'shift_12' then a.shift_12 when 'shift_24' then a.shift_24 else false end) as first_day,
           coalesce(km_between(n.home_lat, n.home_lng, pt.lat, pt.lng),
                    case when lower(trim(n.home_district)) = lower(trim(p_district)) then 2 end) as km
    from s cross join pt join nurses n on nurse_can_take(n.id, s.id) and p_zone = any(n.zone_ids)
    left join nurse_presence pr on pr.nurse_id = n.id
    where n.contract_accepted_at is not null and license_ok(n.id, p_at)
  )
  select c.id, c.online, greatest(c.days, 1), coalesce(c.km < 6, false),
         (case when c.online then 1000 else 0 end + c.days * 40 + least(c.points, 200) + coalesce(c.rating_avg, 4) * 20 - coalesce(c.km, 8) * 5
          + case when c.avatar_path is not null then 40 else 0 end
          + case when exists (select 1 from nurse_documents d where d.nurse_id = c.id and d.kind = 'experience' and d.verified) then 40 else 0 end)::numeric
  from c
  where (c.online or (c.first_day and schedule_fresh(c.id)))
    and not exists (select 1 from ses where nurse_busy(c.id, ses.st, ses.en) is not null)
    -- said yes to another family and waiting for it to be confirmed
    and not exists (select 1 from offers o join requests r on r.id = o.request_id join services sv on sv.id = r.service_id,
          generate_series(0, greatest(coalesce(r.sessions, 1), 1) - 1) j, ses
        where o.nurse_id = c.id and o.status = 'accepted' and r.status = 'nurse_accepted'
          and r.scheduled_at + make_interval(days => j * greatest(r.every_days, 1)) < ses.en
          and r.scheduled_at + make_interval(days => j * greatest(r.every_days, 1), mins => (sv.hours * 60)::int) > ses.st)
$$;

create or replace function provider_card(p_nurse uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', n.id,
    'name', concat_ws(' ', split_part(trim(n.full_name), ' ', 1), nullif(left(split_part(trim(n.full_name), ' ', 2), 1), '') || '.'),
    'gender', n.gender, 'category', n.category, 'avatar', n.avatar_path,
    'rating', case when rt.k >= 3 then round(rt.a, 1) end, 'ratings', case when rt.k >= 3 then rt.k end,
    'visits', (select count(*) from visits v where v.nurse_id = n.id and v.status = 'completed'),
    'years', case when exists (select 1 from nurse_documents d where d.nurse_id = n.id and d.kind = 'experience' and d.verified) then n.experience_years end,
    'review', (select left(r.comment, 160) from ratings r join visits v on v.id = r.visit_id where v.nurse_id = n.id and r.published and r.stars >= 4
               and coalesce(trim(r.comment), '') <> '' order by r.published_at desc limit 1))
  from nurses n cross join lateral (select count(*) as k, avg(r.stars)::numeric as a from ratings r join visits v on v.id = r.visit_id where v.nurse_id = n.id) rt
  where n.id = p_nurse
$$;

create or replace function public_providers(p_service smallint, p_zone smallint, p_at timestamptz, p_package smallint default null,
  p_district text default null, p_lat double precision default null, p_lng double precision default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare pk packages; res jsonb;
begin
  perform limit_public_form('providers', 60, 300);
  if p_at is null or p_at < now() - interval '10 minutes' or p_at > now() + interval '60 days' then return '[]'; end if;
  if p_package is not null then select * into pk from packages where id = p_package and active; end if;
  select coalesce(jsonb_agg(provider_card(o.nurse_id) || jsonb_build_object('online', o.online, 'near', o.near, 'days', o.days) order by o.score desc), '[]') into res
  from (select * from open_providers(coalesce(pk.service_id, p_service), p_zone, p_at, coalesce(pk.sessions, 1), coalesce(pk.every_days, 1), p_district, p_lat, p_lng)
        order by score desc limit 12) o;
  return res;
end $$;

-- ---------- 4. The choice ----------
-- the chosen one is asked alone. Once they said no or let it pass: nobody else when the family asked for that, else the nearest
select pg_temp.patch('auto_dispatch(uuid)', $a$rec record; oid uuid; k int := 0;
begin$a$, $a$rec record; oid uuid; k int := 0; q requests;
begin
  select * into q from requests where id = p_request;
  if q.status = 'new' and q.chosen_nurse is not null then
    if not exists (select 1 from offers where request_id = p_request and nurse_id = q.chosen_nurse and sent_at >= q.chosen_at) then
      insert into offers (request_id, nurse_id, sent_by, sent_at, expires_at)
      values (p_request, q.chosen_nurse, null, greatest(now(), q.chosen_at), now() + make_interval(mins => offer_minutes(p_request)))
      returning id into oid;
      insert into visit_events (request_id, offer_id, type, note) values (p_request, oid, 'offer_sent', 'chosen');
      update requests set status = 'offered' where id = p_request;
      return 1;
    end if;
    if q.chosen_only then return 0; end if;
  end if;$a$);

-- "free now" counts as available for an urgent visit
select pg_temp.patch('suggest_nurses_internal(uuid, integer)', $a$else a.quick or a.shift_12 or a.shift_24 end, false) as avail$a$,
  $a$else a.quick or a.shift_12 or a.shift_24 end, false)
             or (r.kind = 'quick' and soon(r.local_at at time zone 'Africa/Cairo') and exists (select 1 from nurse_presence pr where pr.nurse_id = n.id and pr.online_until > now())) as avail$a$);

-- public_book takes the choice. Only the new arguments and the new columns are added, the rest of it stays as it is
do $do$
declare fn regprocedure; src text; was text;
begin
  select p.oid::regprocedure into strict fn from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'public_book';
  src := pg_get_functiondef(fn);
  was := src; src := replace(src, $a$p_local_phone text DEFAULT NULL::text$a$, $a$p_local_phone text DEFAULT NULL::text, p_provider uuid DEFAULT NULL::uuid, p_provider_only boolean DEFAULT false$a$);
  if src = was then raise exception 'public_book: arguments not found'; end if;
  was := src; src := replace(src, $a$local_name, local_phone)
  values ($a$, $a$local_name, local_phone, chosen_nurse, chosen_at, chosen_only)
  values ($a$);
  if src = was then raise exception 'public_book: columns not found'; end if;
  was := src; src := replace(src, $a$nullif(v_local, ''))
  returning * into r;$a$, $a$nullif(v_local, ''),
          p_provider, case when p_provider is not null then now() end, p_provider is not null and coalesce(p_provider_only, false))
  returning * into r;$a$);
  if src = was then raise exception 'public_book: values not found'; end if;
  was := src; src := replace(src, $a$  perform limit_public_form('book', 8, 25);$a$, $a$  if p_provider is not null and not exists (select 1 from open_providers(p_service, p_zone, p_scheduled_at, coalesce(pk.sessions, 1), coalesce(pk.every_days, 1), p_district, p_lat, p_lng) o where o.nurse_id = p_provider) then
    raise exception 'اللي اخترته مابقاش متاح في الميعاد ده. اختار حد تاني من المتاحين';
  end if;
  perform limit_public_form('book', 8, 25);$a$);
  if src = was then raise exception 'public_book: limit not found'; end if;
  execute 'drop function ' || fn;
  execute src;
  select p.oid::regprocedure into strict fn from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'public_book';
  execute 'revoke all on function ' || fn || ' from public';
  execute 'grant execute on function ' || fn || ' to anon, authenticated, service_role';
end $do$;

create or replace function can_choose(r requests) returns boolean language sql stable security definer set search_path = public as $$
  select r.status in ('new', 'offered') and r.scheduled_at > now() and not exists (select 1 from offers where request_id = r.id and status in ('accepted', 'confirmed'))
$$;

-- from the tracking page: whoever already said no to this request is left out
create or replace function public_provider_options(p_token uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r requests; p patients; res jsonb;
begin
  select * into r from requests where track_token = p_token;
  if r.id is null or not can_choose(r) then return '[]'; end if;
  select * into p from patients where id = r.patient_id;
  select coalesce(jsonb_agg(provider_card(o.nurse_id) || jsonb_build_object('online', o.online, 'near', o.near, 'days', o.days) order by o.score desc), '[]') into res
  from (select * from open_providers(r.service_id, p.zone_id, r.scheduled_at, r.sessions, r.every_days, p.district, p.lat, p.lng) x
        where not exists (select 1 from offers f where f.request_id = r.id and f.nurse_id = x.nurse_id and f.status in ('declined', 'expired'))
        order by x.score desc limit 12) o;
  return res;
end $$;

create or replace function public_choose_provider(p_token uuid, p_provider uuid, p_only boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare r requests; k int;
begin
  select * into r from requests where track_token = p_token for update;
  if r.id is null then raise exception 'اللينك ده مش صحيح'; end if;
  if not can_choose(r) then raise exception 'مقدم الخدمة اتحدد خلاص. لو عايز تغيّره كلمنا'; end if;
  if not exists (select 1 from jsonb_array_elements(public_provider_options(p_token)) x where (x->>'id')::uuid = p_provider) then
    raise exception 'اللي اخترته مابقاش متاح في الميعاد ده. اختار حد تاني من المتاحين';
  end if;
  if r.chosen_nurse = p_provider and exists (select 1 from offers where request_id = r.id and nurse_id = p_provider and status = 'sent') then
    update requests set chosen_only = coalesce(p_only, false) where id = r.id;      -- pressed twice: already being asked
    return;
  end if;
  perform limit_public_form('choose', 10, 30);
  update offers set status = 'withdrawn' where request_id = r.id and status = 'sent';
  -- clock_timestamp: a second choice is always later than the offers before it
  update requests set status = 'new', chosen_nurse = p_provider, chosen_at = clock_timestamp(), chosen_only = coalesce(p_only, false) where id = r.id;
  k := auto_dispatch(r.id);
  if k = 0 then raise exception 'ماقدرناش نبعتله الطلب، جرّب تاني'; end if;
end $$;

-- the chosen one said no, changed their mind or did not answer: the family hears it and can pick again.
-- An unanswered request also ends "free now", whoever sent it
create or replace function offer_closed() returns trigger language plpgsql security definer set search_path = public as $$
declare q requests;
begin
  select * into q from requests where id = new.request_id;
  if q.chosen_nurse = new.nurse_id and q.status <> 'cancelled' then
    insert into visit_events (request_id, offer_id, type, note) values (q.id, new.id, 'choice_declined', case when q.chosen_only then 'only' else 'others' end);
  end if;
  if new.status = 'expired' then
    update nurse_presence set online_until = null where nurse_id = new.nurse_id and online_until > now();
    if found then perform nurse_notice(new.nurse_id, 'online_off', q.code::text); end if;
  end if;
  return null;
end $$;
revoke all on function offer_closed() from public, anon, authenticated;
drop trigger if exists offers_closed on offers;
create trigger offers_closed after update of status on offers for each row
  when (new.status in ('declined', 'expired') and old.status in ('sent', 'accepted')) execute function offer_closed();

-- what the family sees about the person: chosen and being asked, said yes, or going to the visit
create or replace function provider_seen(p_request uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r requests; o offers; v visits;
begin
  select * into r from requests where id = p_request;
  if r.status = 'cancelled' then return null; end if;
  if r.status in ('confirmed', 'in_progress', 'completed') then
    select * into v from visits where request_id = r.id and status not in ('cancelled', 'no_show')
      order by case when status in ('on_the_way', 'arrived', 'started', 'handed_over') then 0 when status in ('confirmed', 'scheduled') then 1 else 2 end,
               case when status in ('confirmed', 'scheduled') then starts_at end, starts_at desc limit 1;
    if v.nurse_id is null or v.nurse_out_at is not null then return null; end if;
    return provider_card(v.nurse_id) || jsonb_build_object('state', 'confirmed');
  end if;
  select * into o from offers where request_id = r.id and status = 'accepted';
  if o.id is not null then return provider_card(o.nurse_id) || jsonb_build_object('state', 'accepted', 'chosen', o.nurse_id is not distinct from r.chosen_nurse); end if;
  if r.chosen_nurse is null then return null; end if;
  select * into o from offers where request_id = r.id and nurse_id = r.chosen_nurse order by sent_at desc limit 1;
  if coalesce(o.status, 'withdrawn') = 'withdrawn' then return null; end if;      -- management is asking someone else
  return provider_card(r.chosen_nurse) || jsonb_build_object('chosen', true, 'only', r.chosen_only,
    'state', case when o.status = 'sent' then 'asked' else 'declined' end, 'until', case when o.status = 'sent' then o.expires_at end);
end $$;

select pg_temp.patch('public_track(uuid)', $a$'visit_status', cur.status,$a$,
  $a$'provider', provider_seen(r.id), 'can_choose', can_choose(r), 'visit_status', cur.status,$a$);
select pg_temp.patch('notify_new_request()', $a$'zone',         z.name_ar,$a$,
  $a$'zone',         z.name_ar, 'chosen', (select full_name from nurses where id = r.chosen_nurse), 'chosen_only', r.chosen_only,$a$);

-- ---------- 5. The nurse's profile and the experience certificate ----------
select pg_temp.patch('link_applicant_nurse(uuid, uuid)', $a$update nurses set gender = coalesce(gender, a.gender),$a$,
  $a$update nurses set gender = coalesce(gender, a.gender), experience_years = coalesce(experience_years, a.experience_years),$a$);
update nurses n set experience_years = a.experience_years
  from applicants a where a.nurse_id = n.id and n.experience_years is null and a.experience_years between 0 and 60;

create or replace function set_my_experience(p_years int) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_nurse_id() is null then raise exception 'الحساب ده مش حساب ممرض'; end if;
  if p_years is null or p_years not between 0 and 60 then raise exception 'اكتب عدد سنين الخبرة'; end if;
  -- once the certificate is checked, the number is management's
  if exists (select 1 from nurse_documents where nurse_id = current_nurse_id() and kind = 'experience' and verified) then raise exception 'سنين خبرتك اتراجعت خلاص. لو عايز تعدّلها كلم الإدارة'; end if;
  update nurses set experience_years = p_years where id = current_nurse_id();
end $$;

create or replace function review_experience(p_nurse uuid, p_ok boolean, p_years int default null, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Only management'; end if;
  if not exists (select 1 from nurse_documents where nurse_id = p_nurse and kind = 'experience') then raise exception 'مفيش شهادة خبرة مرفوعة'; end if;
  if p_ok then
    if p_years is null or p_years not between 0 and 60 then raise exception 'اكتب عدد سنين الخبرة اللي في الشهادة'; end if;
    update nurses set experience_years = p_years where id = p_nurse;
    update nurse_documents set verified = true where nurse_id = p_nurse and kind = 'experience';
  else
    if coalesce(trim(p_note), '') = '' then raise exception 'اكتب السبب عشان يعرف يصلّح إيه'; end if;
    delete from nurse_documents where nurse_id = p_nurse and kind = 'experience' and not verified;
  end if;
  perform nurse_notice(p_nurse, case when p_ok then 'experience_ok' else 'experience_rejected' end, case when p_ok then p_years::text else trim(p_note) end);
end $$;

select pg_temp.patch('admin_queue()', $a$select 'docs', 2, null, null, n.full_name,$a$,
  $a$select 'experience', 1, null, null, n.full_name, null, n.phone, min(d.uploaded_at), n.id::text
    from nurse_documents d join nurses n on n.id = d.nurse_id
    where d.kind = 'experience' and not d.verified and n.docs_status = 'approved' and n.status = 'approved' group by n.id
    union all
    select 'docs', 2, null, null, n.full_name,$a$);

-- everything the nurse's app needs for the switch, the weekly confirmation and the profile
create or replace function my_presence() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'card', provider_card(n.id), 'online_until', case when pr.online_until > now() then pr.online_until end,
    'confirmed_at', pr.confirmed_at, 'fresh', schedule_fresh(n.id),
    'fresh_until', pr.confirmed_at + make_interval(days => setting_int('availability_fresh_days', 7)),
    'days_next_7', (select count(*) from availability a where a.nurse_id = n.id and a.day between t.d and t.d + 6 and (a.quick or a.shift_12 or a.shift_24)),
    'weekly', coalesce((select jsonb_agg(jsonb_build_object('weekday', w.weekday, 'quick_slots', w.quick_slots, 'shift_12', w.shift_12, 'shift_24', w.shift_24) order by w.weekday)
                        from availability_weekly w where w.nurse_id = n.id), '[]'),
    'chosen_offers', coalesce((select jsonb_agg(o.id) from offers o join requests r on r.id = o.request_id
                               where o.nurse_id = n.id and o.status in ('sent', 'accepted') and r.chosen_nurse = n.id), '[]'),
    'times_chosen', (select count(*) from requests r where r.chosen_nurse = n.id and r.chosen_at > now() - interval '30 days'),
    'years', n.experience_years,
    'experience', case when exists (select 1 from nurse_documents x where x.nurse_id = n.id and x.kind = 'experience' and x.verified) then 'verified'
                       when exists (select 1 from nurse_documents x where x.nurse_id = n.id and x.kind = 'experience') then 'pending' else 'missing' end,
    'steps', jsonb_build_object(
      'docs', n.docs_status = 'approved', 'photo', n.avatar_path is not null,
      'experience', exists (select 1 from nurse_documents x where x.nurse_id = n.id and x.kind = 'experience' and x.verified),
      'home', n.home_lat is not null or n.home_district is not null,
      'schedule', schedule_fresh(n.id) and exists (select 1 from availability a where a.nurse_id = n.id and a.day >= t.d and (a.quick or a.shift_12 or a.shift_24))))
  from nurses n cross join (select (now() at time zone 'Africa/Cairo')::date as d) t left join nurse_presence pr on pr.nurse_id = n.id
  where n.id = current_nurse_id()
$$;

-- ---------- 6. Who may call what ----------
revoke all on function availability_horizon(), cairo_weekday(date), schedule_fresh(uuid), nurse_notice(uuid, text, text), remind_availability(), warn_online_ending(), roll_weekly(), soon(timestamptz),
  open_providers(smallint, smallint, timestamptz, int, int, text, double precision, double precision), provider_card(uuid), provider_seen(uuid), can_choose(requests)
  from public, anon, authenticated;
revoke all on function confirm_my_availability(), set_my_online(int), save_my_weekly(smallint[], time_slot[], boolean, boolean), my_presence(), set_my_experience(int),
  review_experience(uuid, boolean, int, text) from public, anon;
grant execute on function confirm_my_availability(), set_my_online(int), save_my_weekly(smallint[], time_slot[], boolean, boolean), my_presence(), set_my_experience(int),
  review_experience(uuid, boolean, int, text) to authenticated;
revoke all on function public_providers(smallint, smallint, timestamptz, smallint, text, double precision, double precision), public_provider_options(uuid),
  public_choose_provider(uuid, uuid, boolean) from public;
grant execute on function public_providers(smallint, smallint, timestamptz, smallint, text, double precision, double precision), public_provider_options(uuid),
  public_choose_provider(uuid, uuid, boolean) to anon, authenticated, service_role;
