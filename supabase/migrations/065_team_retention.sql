-- 065: finding nurses and keeping them
--   1. every application knows where it came from, including which nurse referred it
--   2. which source brings people who stay (not just people who apply)
--   3. who in the team needs a call now, and why; calls are logged so nobody is called twice for the same thing
--   4. a one-question monthly check with each nurse
--   5. where we are short of nurses
-- No pay amounts or bonuses here: those are decided by the owners.

-- ---------- 1. source and referral ----------
-- applicants.source: a group, optionally with a detail after a colon: facebook, fb-group:nurses-giza, referral:1007
-- referred_by has no foreign key on purpose: a second link from applicants to nurses makes the app's "applicants, nurses(...)" query ambiguous
alter table applicants add column if not exists referred_by uuid;
create index if not exists applicants_referred_by on applicants (referred_by) where referred_by is not null;

create or replace function applicant_source() returns trigger language plpgsql security definer set search_path = public as $$
declare c text;
begin
  new.source := left(nullif(trim(new.source), ''), 80);
  c := substring(new.source from '^(?:referral:)?([0-9]{1,8})$');
  if c is not null then
    new.source := 'referral:' || c;
    select id into new.referred_by from nurses where code = c::int and status not in ('banned', 'removed');
  end if;
  return new;
end $$;
drop trigger if exists applicants_source on applicants;
create trigger applicants_source before insert on applicants for each row execute function applicant_source();

-- the nurse's own code and the people who applied with it: first name and progress only, never why someone was refused
create or replace function my_referrals()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('code', n.code, 'people', coalesce((
    select jsonb_agg(jsonb_build_object('name', split_part(a.full_name, ' ', 1), 'stage', a.stage, 'applied', a.created_at,
             'visits', (select count(*) from visits v where v.nurse_id = a.nurse_id and v.status = 'completed')) order by a.created_at desc)
    from applicants a where a.referred_by = n.id), '[]'::jsonb))
  from nurses n where n.id = current_nurse_id()
$$;

-- ---------- 2. which source brings people who stay ----------
create or replace function hiring_sources(p_days int default 90)
returns table (source text, applied int, interviewed int, activated int, five_visits int, still_working int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Only management'; end if;
  return query
    with x as (
      select coalesce(split_part(a.source, ':', 1), 'unknown') as src, a.stage::text as stage, a.activated_at, a.orientation_id,
             (select count(*) from visits v where v.nurse_id = a.nurse_id and v.status = 'completed') as done,
             exists (select 1 from visits v where v.nurse_id = a.nurse_id and v.status not in ('cancelled', 'no_show')
                       and v.starts_at > now() - interval '30 days') as recent
      from applicants a where a.created_at > now() - make_interval(days => p_days))
    select src, count(*)::int,
           (count(*) filter (where stage in ('orientation', 'documents', 'accepted') or orientation_id is not null))::int,
           (count(*) filter (where activated_at is not null))::int,
           (count(*) filter (where done >= 5))::int,
           (count(*) filter (where activated_at is not null and recent))::int
    from x group by src order by 4 desc, 2 desc, 1;
end $$;

-- ---------- 3. follow-up calls ----------
create table if not exists nurse_contacts (
  id         bigserial primary key,
  nurse_id   uuid not null references nurses(id) on delete cascade,
  reasons    text[] not null default '{}',
  note       text,
  by_id      uuid references profiles(id) default auth.uid(),
  at         timestamptz not null default now()
);
create index if not exists nurse_contacts_nurse on nurse_contacts (nurse_id, at desc);
alter table nurse_contacts enable row level security;
drop policy if exists nurse_contacts_staff on nurse_contacts;
create policy nurse_contacts_staff on nurse_contacts for select to authenticated using (is_staff());
revoke all on nurse_contacts from anon, authenticated;
grant select on nurse_contacts to authenticated;
grant all on nurse_contacts to service_role;

create or replace function log_nurse_contact(p_nurse uuid, p_reasons text[] default '{}', p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Only management'; end if;
  insert into nurse_contacts (nurse_id, reasons, note) values (p_nurse, coalesce(p_reasons, '{}'), nullif(trim(p_note), ''));
end $$;

-- ---------- 4. the monthly question: "would you recommend working with us to a colleague?" 0 to 10 ----------
create table if not exists nurse_pulse (
  id         bigserial primary key,
  nurse_id   uuid not null references nurses(id) on delete cascade,
  score      smallint not null check (score between 0 and 10),
  comment    text,
  at         timestamptz not null default now()
);
create index if not exists nurse_pulse_nurse on nurse_pulse (nurse_id, at desc);
alter table nurse_pulse enable row level security;
drop policy if exists nurse_pulse_staff on nurse_pulse;
create policy nurse_pulse_staff on nurse_pulse for select to authenticated using (is_staff());
revoke all on nurse_pulse from anon, authenticated;
grant select on nurse_pulse to authenticated;
grant all on nurse_pulse to service_role;

-- asked after three finished visits, then every 30 days
create or replace function my_pulse_due() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from nurses where id = current_nurse_id() and status = 'approved')
     and (select count(*) from visits where nurse_id = current_nurse_id() and status = 'completed') >= 3
     and not exists (select 1 from nurse_pulse where nurse_id = current_nurse_id() and at > now() - interval '30 days')
$$;
create or replace function submit_pulse(p_score int, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if current_nurse_id() is null then raise exception 'الحساب ده مش حساب ممرض'; end if;
  if p_score is null or p_score not between 0 and 10 then raise exception 'اختار رقم من 0 لـ 10'; end if;
  if not my_pulse_due() then raise exception 'رأيك وصلنا خلاص، شكراً'; end if;
  insert into nurse_pulse (nurse_id, score, comment) values (current_nurse_id(), p_score, left(nullif(trim(p_comment), ''), 1000));
end $$;

-- ---------- who needs a call, and why ----------
-- reasons, most serious first:
--   unhappy     last answer to the monthly question was 6 or less
--   low_rating  a family gave 1 or 2 stars in the last 30 days
--   idle        registered days this week but has had no visit for two weeks: the shortage is on our side
--   drifting    used to work, no visit for two weeks and no days registered: probably leaving
--   no_first    activated a week ago or more and has not had a first visit
--   pay / far   turned down two requests or more this month for that reason
--   late        late (over 10 minutes) twice or more this month
--   first_visit finished the first visit this week (three visits at most): ask how it went
--   month1 / month3   the check-in call around day 30 and day 90
-- A call clears every reason for 14 days, except a new low rating or a new low answer that came after the call.
create or replace function team_care()
returns table (nurse_id uuid, full_name text, phone text, gender text, category nurse_category, since timestamptz,
               visits_total int, visits_30 int, last_visit timestamptz, next_visit timestamptz, days_next_7 int,
               offers_30 int, accepted_30 int, late_30 int, rating numeric, pulse smallint, pulse_comment text, pulse_at timestamptz,
               contact_at timestamptz, contact_note text, reasons text[])
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare d date := (now() at time zone 'Africa/Cairo')::date;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  return query
    with b as (
      select n.id, n.full_name, n.phone, n.gender, n.category, n.rating_avg,
             coalesce((select max(a.activated_at) from applicants a where a.nurse_id = n.id), n.created_at) as since,
             v.total, v.d30, v.first_at, v.last_at, v.next_at, v.late,
             (select count(*)::int from availability a where a.nurse_id = n.id and a.day between d and d + 6 and (a.quick or a.shift_12 or a.shift_24)) as days7,
             o.sent, o.yes, o.pay, o.far,
             (select max(r.created_at) from ratings r join visits rv on rv.id = r.visit_id where rv.nurse_id = n.id and r.stars <= 2 and r.created_at > now() - interval '30 days') as bad_at,
             p.score, p.comment, p.at as p_at, c.at as c_at, c.note
      from nurses n
      cross join lateral (
        select (count(*) filter (where x.status = 'completed'))::int as total,
               (count(*) filter (where x.status = 'completed' and x.starts_at > now() - interval '30 days'))::int as d30,
               min(x.starts_at) filter (where x.status = 'completed') as first_at,
               max(x.starts_at) filter (where x.status = 'completed') as last_at,
               min(x.starts_at) filter (where x.status not in ('completed', 'cancelled', 'no_show')) as next_at,
               (count(*) filter (where x.late_minutes > 10 and x.starts_at > now() - interval '30 days'))::int as late
        from visits x where x.nurse_id = n.id) v
      cross join lateral (
        select (count(*) filter (where x.status <> 'withdrawn'))::int as sent,
               (count(*) filter (where x.status in ('accepted', 'confirmed')))::int as yes,
               count(*) filter (where x.decline_reason = 'pay') as pay, count(*) filter (where x.decline_reason = 'far') as far
        from offers x where x.nurse_id = n.id and x.sent_at > now() - interval '30 days') o
      left join lateral (select x.score, x.comment, x.at from nurse_pulse x where x.nurse_id = n.id order by x.at desc limit 1) p on true
      left join lateral (select x.at, x.note from nurse_contacts x where x.nurse_id = n.id order by x.at desc limit 1) c on true
      where n.status = 'approved'
    ), w as (
      select b.*, coalesce(b.c_at, '-infinity') < now() - interval '14 days' as open,
             b.next_at is null and coalesce(b.last_at, '-infinity') < now() - interval '14 days' as quiet,
             extract(day from now() - b.since)::int as age
      from b)
    select id, full_name, phone, gender, category, since, total, d30, last_at, next_at, days7, sent, yes, late, rating_avg,
           score, comment, p_at, c_at, note,
           array_remove(array[
             case when score <= 6 and p_at > now() - interval '60 days' and p_at > coalesce(c_at, '-infinity') then 'unhappy' end,
             case when bad_at > coalesce(c_at, '-infinity') then 'low_rating' end,
             case when open and total > 0 and quiet and days7 > 0 then 'idle' end,
             case when open and total > 0 and quiet and days7 = 0 then 'drifting' end,
             case when open and total = 0 and next_at is null and age >= 7 then 'no_first' end,
             case when open and pay >= 2 then 'pay' end,
             case when open and far >= 2 then 'far' end,
             case when open and late >= 2 then 'late' end,
             case when open and total <= 3 and first_at > now() - interval '7 days' then 'first_visit' end,
             case when open and total > 0 and age between 25 and 45 then 'month1' end,
             case when open and total > 0 and age between 85 and 105 then 'month3' end], null)
    from w order by full_name;
end $$;

-- ---------- 5. where we are short ----------
-- ready: activated nurses who cover the zone and may do this kind of work (same matching rule as the offers)
create or replace function team_capacity()
returns table (zone text, category nurse_category, ready int, women int, free_this_week int, requests_30 int, nobody_30 int)
language plpgsql stable security definer set search_path = public as $$
declare d date := (now() at time zone 'Africa/Cairo')::date;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  return query
    select z.name_ar, k.c, nn.ready, nn.women, nn.free, rr.total, rr.nobody
    from zones z cross join (select unnest(enum_range(null::nurse_category)) as c) k
    cross join lateral (
      select count(*)::int as ready, (count(*) filter (where n.gender = 'female'))::int as women,
             (count(*) filter (where exists (select 1 from availability a where a.nurse_id = n.id and a.day between d and d + 6 and (a.quick or a.shift_12 or a.shift_24))))::int as free
      from nurses n where n.status = 'approved' and z.id = any(n.zone_ids)
        and (n.category = k.c or k.c = 'aide' or (k.c = 'technician' and n.category = 'specialist'))) nn
    cross join lateral (
      -- nobody: we asked at least one nurse and none of them took it
      select count(*)::int as total, (count(*) filter (where
               exists (select 1 from offers o where o.request_id = r.id and o.status in ('declined', 'expired'))
               and not exists (select 1 from offers o where o.request_id = r.id and o.status in ('sent', 'accepted', 'confirmed'))
               and not exists (select 1 from visits v where v.request_id = r.id and v.nurse_id is not null)))::int as nobody
      from requests r join patients p on p.id = r.patient_id join services s on s.id = r.service_id
      where p.zone_id = z.id and s.category = k.c and r.created_at > now() - interval '30 days') rr
    where z.active order by rr.nobody desc, rr.total desc, z.id, k.c;
end $$;

-- ---------- grants ----------
revoke all on function applicant_source() from public, anon, authenticated;
revoke all on function my_referrals(), hiring_sources(int), log_nurse_contact(uuid, text[], text), my_pulse_due(), submit_pulse(int, text), team_care(), team_capacity() from public, anon;
grant execute on function my_referrals(), hiring_sources(int), log_nurse_contact(uuid, text[], text), my_pulse_due(), submit_pulse(int, text), team_care(), team_capacity() to authenticated, service_role;
