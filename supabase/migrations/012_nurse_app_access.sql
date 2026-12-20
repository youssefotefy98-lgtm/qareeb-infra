-- =========================================================
-- 012: what the nurse app can see (20 Dec 2026)
-- Before: a nurse with an open (unconfirmed) offer could read the whole
-- request row (company share, partner commission) and the patient's address.
-- Now: nurses read through three functions that return only what they need:
--   my_offers()   open offers: service, time, zone, her amount. No patient details.
--   my_visits()   confirmed visits: patient, address and map, from confirmation on.
--   my_summary()  her earnings this pay cycle, points and rating.
-- Direct reads of requests and patients by nurses are removed.
-- =========================================================

drop policy if exists nurse_requests on requests;
drop policy if exists nurse_patients on patients;

create or replace function my_offers()
returns table (
  offer_id uuid, status offer_status, request_code int, service text, service_kind service_kind, hours numeric,
  scheduled_at timestamptz, zone text, amount numeric, note text, urgent boolean,
  sent_at timestamptz, expires_at timestamptz)
language sql stable security definer set search_path = public as $$
  select o.id, o.status, r.code, s.name_ar, s.kind, s.hours,
         r.scheduled_at, z.name_ar, r.nurse_amount, r.admin_note, r.urgent,
         o.sent_at, o.expires_at
  from offers o
  join requests r on r.id = o.request_id
  join services s on s.id = r.service_id
  join patients p on p.id = r.patient_id
  left join zones z on z.id = p.zone_id
  where o.nurse_id = current_nurse_id()
    and o.status in ('sent', 'accepted')
    and r.status in ('offered', 'nurse_accepted')
  order by r.scheduled_at
$$;

create or replace function my_visits(p_include_recent boolean default false)
returns table (
  visit_id uuid, status visit_status, request_code int, service text, service_kind service_kind,
  starts_at timestamptz, ends_at timestamptz, patient_name text, age smallint, gender text,
  diagnosis text, allergies text, address text, lat double precision, lng double precision, zone text,
  amount numeric, note text, late_minutes int)
language sql stable security definer set search_path = public as $$
  select v.id, v.status, r.code, s.name_ar, s.kind,
         v.starts_at, v.ends_at, p.full_name, p.age, p.gender,
         p.diagnosis, p.allergies, p.address, p.lat, p.lng, z.name_ar,
         r.nurse_amount, r.admin_note, v.late_minutes
  from visits v
  join requests r on r.id = v.request_id
  join services s on s.id = r.service_id
  join patients p on p.id = r.patient_id
  left join zones z on z.id = p.zone_id
  where v.nurse_id = current_nurse_id()
    and (v.status not in ('completed', 'cancelled', 'no_show')
         or (p_include_recent and v.status = 'completed' and v.starts_at > now() - interval '7 days'))
  order by v.starts_at
$$;

create or replace function my_summary()
returns table (
  full_name text, gender text, points int, rating numeric,
  cycle_start date, cycle_end date, cycle_earnings numeric, cycle_visits int)
language plpgsql stable security definer set search_path = public as $$
declare
  n nurses;
  days int := setting_int('payout_cycle_days', 14);
  epoch date := date '2026-01-04';               -- cycles start on Sundays, every N days from here
  today date := (now() at time zone 'Africa/Cairo')::date;
  cs date;
begin
  select * into n from nurses where id = current_nurse_id();
  if n.id is null then return; end if;
  cs := epoch + ((today - epoch) / days) * days;
  return query
  select n.full_name, n.gender, n.points, n.rating_avg, cs, cs + days - 1,
         coalesce(sum(r.nurse_amount), 0), count(*)::int
  from visits v join requests r on r.id = v.request_id
  where v.nurse_id = n.id and v.status = 'completed'
    and (v.starts_at at time zone 'Africa/Cairo')::date between cs and cs + days - 1;
end $$;

revoke all on function my_offers() from public, anon;
revoke all on function my_visits(boolean) from public, anon;
revoke all on function my_summary() from public, anon;
grant execute on function my_offers(), my_visits(boolean), my_summary() to authenticated;

-- Cancelling a request also closes its open offers and visits, so the nurse
-- app and the reminders stop for it.
create or replace function close_on_cancel() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    update offers set status = 'withdrawn' where request_id = new.id and status in ('sent', 'accepted');
    update visits set status = 'cancelled' where request_id = new.id and status not in ('completed', 'cancelled', 'no_show');
  end if;
  return new;
end $$;
drop trigger if exists requests_close_on_cancel on requests;
create trigger requests_close_on_cancel after update of status on requests
  for each row execute function close_on_cancel();
