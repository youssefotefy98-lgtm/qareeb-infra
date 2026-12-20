-- =========================================================
-- 002: notify n8n when a new request is created
-- On insert into requests, the database posts the request's details and the
-- top 3 suggested nurses to n8n (async, via pg_net). n8n then sends the
-- WhatsApp alert to management. n8n needs no database access for this.
--
-- The shared secret is NOT in this file. The migration runner passes it as the
-- psql variable :webhook_secret and it is stored in settings.
-- =========================================================

create extension if not exists pg_net with schema extensions;

insert into settings (key, value) values
  ('n8n_new_request_url', to_jsonb('http://n8n-n8n-1:5678/webhook/qareeb-new-request'::text)),
  ('n8n_webhook_secret',  to_jsonb(:'webhook_secret'::text))
on conflict (key) do update set value = excluded.value;

-- suggest_nurses lists nurses with their points and distance: management only.
-- The logic moves to suggest_nurses_internal (callable by nobody but its owner);
-- suggest_nurses becomes a staff-checked wrapper. The trigger uses the internal one.
alter function suggest_nurses(uuid, int) rename to suggest_nurses_internal;
revoke all on function suggest_nurses_internal(uuid, int) from public, anon, authenticated;

create or replace function suggest_nurses(p_request uuid, p_limit int default 3)
returns table (nurse_id uuid, full_name text, category nurse_category, distance_km numeric, available boolean, points int, rating numeric, score numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_staff() and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only management can see nurse suggestions';
  end if;
  return query select * from suggest_nurses_internal(p_request, p_limit);
end $$;
revoke all on function suggest_nurses(uuid, int) from public, anon;
grant execute on function suggest_nurses(uuid, int) to authenticated, service_role;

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
                                       'address', p.address),
    'zone',         z.name_ar,
    'partner',      pt.name,
    'price',        jsonb_build_object('total', r.total, 'nurse', r.nurse_amount,
                                       'partner', r.partner_amount, 'company', r.company_amount),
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

drop trigger if exists requests_notify_new on requests;
create trigger requests_notify_new after insert on requests
  for each row execute function notify_new_request();

-- Tighten what the public (anon) key can do. Self-hosted Supabase grants new
-- tables and functions to anon by default; RLS already blocks the rows, but
-- functions such as suggest_nurses would still answer. Keep anon to the catalogue.
revoke all on all tables    in schema public from anon;
revoke all on all functions in schema public from anon;
revoke all on all sequences in schema public from anon;
grant select on zones, services to anon;
alter default privileges for role postgres in schema public revoke all on tables    from anon;
alter default privileges for role postgres in schema public revoke all on functions from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;


-- The booking website (not signed in) can read the zones and active services
drop policy if exists anon_read_zones on zones;
drop policy if exists anon_read_services on services;
create policy anon_read_zones    on zones    for select to anon using (active);
create policy anon_read_services on services for select to anon using (active);
