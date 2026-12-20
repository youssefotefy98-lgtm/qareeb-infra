-- =========================================================
-- 010: app first, WhatsApp as the fallback (owner decision, 20 Dec 2026)
--
-- Offer to a nurse:
--   0 min   app push notification (sent by the Qareeb app; no WhatsApp)
--   30 min  no reply -> WhatsApp reminder to the nurse
--   60 min  still no reply -> offer expires, request goes back to "new",
--           management is told to pick someone else
-- Confirmed visit:
--   60 min before -> reminder to the nurse
--   30 min before and she has not pressed "on the way" -> alert to management
--
-- The database runs these checks every minute itself (pg_cron), and each one
-- is written as a visit_event, so n8n sends the message through the same
-- webhook as every other step (009). All timings live in settings.
-- Also adds push_subscriptions for the app's notifications.
-- =========================================================

insert into settings (key, value) values
  ('offer_whatsapp_after_minutes', '30'),
  ('offer_expire_after_minutes',   '60'),
  ('visit_reminder_minutes',       '60'),
  ('not_moving_alert_minutes',     '30')
on conflict (key) do nothing;

alter type visit_event_type add value if not exists 'offer_reminder';
alter type visit_event_type add value if not exists 'offer_expired';
alter type visit_event_type add value if not exists 'visit_reminder';
alter type visit_event_type add value if not exists 'not_moving';

alter table offers add column if not exists whatsapp_sent_at timestamptz;
alter table visits add column if not exists reminder_sent_at   timestamptz;
alter table visits add column if not exists not_moving_alert_at timestamptz;

create or replace function setting_int(p_key text, p_default int) returns int
language sql stable as $$
  select coalesce((select (value #>> '{}')::int from settings where key = p_key), p_default)
$$;

-- The offer now stays open for the full hour
create or replace function send_offer(p_request uuid, p_nurse uuid, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare oid uuid;
begin
  if not is_staff() then raise exception 'Only management can send requests to nurses'; end if;
  update offers set status = 'withdrawn' where request_id = p_request and status = 'sent';
  insert into offers (request_id, nurse_id, sent_by, expires_at)
    values (p_request, p_nurse, auth.uid(), now() + make_interval(mins => setting_int('offer_expire_after_minutes', 60)))
    returning id into oid;
  update requests set status = 'offered', admin_note = coalesce(p_note, admin_note) where id = p_request;
  insert into visit_events (request_id, type, actor_id, note) values (p_request, 'offer_sent', auth.uid(), p_note);
  return oid;
end $$;

create or replace function run_offer_timers() returns void
language plpgsql security definer set search_path = public as $$
declare o record;
begin
  -- 30 min without a reply: WhatsApp reminder, once
  for o in
    select * from offers
    where status = 'sent' and whatsapp_sent_at is null and expires_at > now()
      and sent_at <= now() - make_interval(mins => setting_int('offer_whatsapp_after_minutes', 30))
    for update skip locked
  loop
    update offers set whatsapp_sent_at = now() where id = o.id;
    insert into visit_events (request_id, type, note)
    values (o.request_id, 'offer_reminder', to_char(o.expires_at at time zone 'Africa/Cairo', 'HH24:MI'));
  end loop;

  -- Past the deadline: expire, put the request back, tell management
  for o in
    select * from offers where status = 'sent' and expires_at <= now()
    for update skip locked
  loop
    update offers set status = 'expired' where id = o.id;
    update requests set status = 'new' where id = o.request_id and status = 'offered';
    insert into visit_events (request_id, type) values (o.request_id, 'offer_expired');
  end loop;
end $$;

create or replace function run_visit_timers() returns void
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  for v in
    select * from visits
    where status in ('scheduled', 'confirmed') and reminder_sent_at is null
      and starts_at > now()
      and starts_at <= now() + make_interval(mins => setting_int('visit_reminder_minutes', 60))
    for update skip locked
  loop
    update visits set reminder_sent_at = now() where id = v.id;
    insert into visit_events (visit_id, request_id, type) values (v.id, v.request_id, 'visit_reminder');
  end loop;

  for v in
    select * from visits
    where status in ('scheduled', 'confirmed') and not_moving_alert_at is null
      and starts_at <= now() + make_interval(mins => setting_int('not_moving_alert_minutes', 30))
      and starts_at > now() - interval '3 hours'
    for update skip locked
  loop
    update visits set not_moving_alert_at = now() where id = v.id;
    insert into visit_events (visit_id, request_id, type) values (v.id, v.request_id, 'not_moving');
  end loop;
end $$;

revoke all on function run_offer_timers() from public, anon, authenticated;
revoke all on function run_visit_timers() from public, anon, authenticated;

-- Every minute, inside the database
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'qareeb-timers';
select cron.schedule('qareeb-timers', '* * * * *', 'select public.run_offer_timers(); select public.run_visit_timers();');

-- Web push subscriptions (one row per device the user allowed notifications on)
create table if not exists push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references profiles(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now(),
  last_ok_at  timestamptz
);
alter table push_subscriptions enable row level security;
drop policy if exists staff_all on push_subscriptions;
create policy staff_all on push_subscriptions for all to authenticated using (is_staff()) with check (is_staff());
drop policy if exists own_push on push_subscriptions;
create policy own_push on push_subscriptions for all to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());
grant select, insert, update, delete on push_subscriptions to authenticated, service_role;
revoke all on push_subscriptions from anon;

-- The address stays hidden on the new offer events too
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
  select * into o from offers where request_id = r.id order by sent_at desc limit 1;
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
