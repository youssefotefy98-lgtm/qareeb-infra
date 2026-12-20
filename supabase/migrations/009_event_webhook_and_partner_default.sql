-- =========================================================
-- 009: (owner decisions, 20 Dec 2026)
-- 1) New partners start at 5% commission; attribution stays 90 days (008).
-- 2) Every step of a request (offer sent, nurse replied, management confirmed,
--    on the way, arrived, started, completed, cancelled) is posted to n8n,
--    which sends the WhatsApp messages. Same secret and pg_net as 002.
--    The payload carries the patient's address only from "admin_confirmed" on,
--    so a nurse never gets it before management confirms her.
-- =========================================================

alter table partners alter column commission_rate set default 0.05;
update partners set commission_rate = 0.05 where commission_rate = 0;

insert into settings (key, value) values
  ('n8n_event_url', to_jsonb('http://n8n-n8n-1:5678/webhook/qareeb-event'::text))
on conflict (key) do nothing;

create or replace function notify_visit_event()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare
  v_url    text := (select value #>> '{}' from settings where key = 'n8n_event_url');
  v_secret text := (select value #>> '{}' from settings where key = 'n8n_webhook_secret');
  r requests; s services; c customers; p patients; z zones; v visits; n nurses; o offers;
  show_address boolean := new.type not in ('offer_sent', 'nurse_accepted', 'nurse_declined');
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

drop trigger if exists visit_events_notify on visit_events;
create trigger visit_events_notify after insert on visit_events
  for each row execute function notify_visit_event();

-- Cancellation is a status change, not a function: record it as an event too
create or replace function log_request_cancel() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    insert into visit_events (request_id, type, actor_id) values (new.id, 'cancelled', auth.uid());
  end if;
  return new;
end $$;
drop trigger if exists requests_log_cancel on requests;
create trigger requests_log_cancel after update of status on requests
  for each row execute function log_request_cancel();
