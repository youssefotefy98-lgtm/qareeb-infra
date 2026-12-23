-- 019: monthly roster, swapping the nurse on some sessions, open shifts nurses can claim, package renewal
--
--   * management can put another nurse on one session, or on every session from a date on.
--   * management can open sessions to the nurses instead: eligible nurses get a notification,
--     claim the shift from the app, and management approves one claim (management still decides).
--   * the nurse who gets a session receives the case details; the one who loses it is told;
--     the customer is told who is coming.
--   * a package can be renewed for the next period with the same nurse in one click.

alter table visits add column if not exists open_since timestamptz;            -- offered to nurses, nobody assigned yet
alter table visit_events add column if not exists target_nurse uuid references nurses(id);

alter type visit_event_type add value if not exists 'nurse_changed';
alter type visit_event_type add value if not exists 'session_removed';
alter type visit_event_type add value if not exists 'shift_open';
alter type visit_event_type add value if not exists 'shift_claimed';

create table if not exists shift_claims (
  id          uuid primary key default gen_random_uuid(),
  visit_id    uuid not null references visits(id) on delete cascade,
  nurse_id    uuid not null references nurses(id),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  created_at  timestamptz not null default now(),
  decided_by  uuid references profiles(id),
  decided_at  timestamptz,
  unique (visit_id, nurse_id)
);
alter table shift_claims enable row level security;
drop policy if exists shift_claims_staff on shift_claims;
create policy shift_claims_staff on shift_claims for all using (is_staff()) with check (is_staff());
drop policy if exists shift_claims_own on shift_claims;
create policy shift_claims_own on shift_claims for select using (nurse_id = current_nurse_id());
grant select on shift_claims to authenticated;
drop trigger if exists shift_claims_audit on shift_claims;
create trigger shift_claims_audit after insert or update or delete on shift_claims for each row execute function audit_row();

-- ---------- helpers ----------
-- can this nurse take this service at all (status, documents, category)
create or replace function nurse_can_take(p_nurse uuid, p_service smallint)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from nurses n join services s on s.id = p_service
    where n.id = p_nurse and n.status = 'approved'
      and (n.docs_status = 'approved' or coalesce((select value #>> '{}' from settings where key = 'require_verified_docs'), 'true') <> 'true')
      and (s.category = n.category or s.category = 'aide' or (s.category = 'technician' and n.category = 'specialist'))
  )
$$;

-- another of the nurse's sessions overlapping [a, b)
create or replace function nurse_busy(p_nurse uuid, p_from timestamptz, p_to timestamptz, p_except uuid[] default '{}')
returns text language sql stable security definer set search_path = public as $$
  select 'عنده جلسة تانية ' || to_char(v.starts_at at time zone 'Africa/Cairo', 'DD/MM الساعة HH24:MI') || ' (طلب #' || r.code || ')'
  from visits v join requests r on r.id = v.request_id
  where v.nurse_id = p_nurse and v.status not in ('cancelled', 'completed', 'no_show')
    and v.id <> all(p_except) and v.starts_at < p_to and v.ends_at > p_from
  order by v.starts_at limit 1
$$;

-- the sessions an action applies to: one, or this one and every later one of the request not started yet
create or replace function sessions_scope(p_visit uuid, p_scope text)
returns setof visits language sql stable security definer set search_path = public as $$
  select v2.* from visits v1 join visits v2 on v2.request_id = v1.request_id
  where v1.id = p_visit and v2.status in ('scheduled', 'confirmed')
    and (v2.id = v1.id or (p_scope = 'rest' and v2.starts_at >= v1.starts_at))
  order by v2.starts_at
$$;

create or replace function sessions_text(p_ids uuid[])
returns text language sql stable security definer set search_path = public as $$
  select case when count(*) = 1
           then 'جلسة ' || coalesce(max(session_no)::text, '') || ' يوم ' || to_char(min(starts_at) at time zone 'Africa/Cairo', 'DD/MM الساعة HH24:MI')
           else count(*) || ' جلسة من ' || to_char(min(starts_at) at time zone 'Africa/Cairo', 'DD/MM') || ' لحد ' || to_char(max(starts_at) at time zone 'Africa/Cairo', 'DD/MM')
                || ' الساعة ' || to_char(min(starts_at) at time zone 'Africa/Cairo', 'HH24:MI') end
  from visits where id = any(p_ids)
$$;

-- ---------- swap the nurse ----------
create or replace function reassign_sessions(p_visit uuid, p_nurse uuid, p_scope text default 'one')
returns int language plpgsql security definer set search_path = public as $$
declare ids uuid[]; r requests; v visits; busy text; old uuid; txt text;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  if p_scope not in ('one', 'rest') then raise exception 'scope?'; end if;
  select array_agg(id) into ids from sessions_scope(p_visit, p_scope);
  if ids is null then raise exception 'مفيش جلسات لسه مابدأتش هنا'; end if;
  select r2.* into r from requests r2 join visits v2 on v2.request_id = r2.id where v2.id = p_visit;
  if not nurse_can_take(p_nurse, r.service_id) then raise exception 'الممرض ده مش مناسب للخدمة دي أو ورقه لسه ماتراجعش'; end if;
  if not exists (select 1 from visits where id = any(ids) and nurse_id is distinct from p_nurse) then raise exception 'هو أصلاً على الجلسات دي'; end if;
  for v in select * from visits where id = any(ids) loop
    busy := nurse_busy(p_nurse, v.starts_at, v.ends_at, ids);
    if busy is not null then raise exception 'مش ممكن: %', busy; end if;
  end loop;
  txt := sessions_text(ids);
  -- tell each nurse who loses sessions
  for old in select distinct nurse_id from visits where id = any(ids) and nurse_id is not null and nurse_id <> p_nurse loop
    insert into visit_events (visit_id, request_id, type, actor_id, target_nurse, note)
    values (ids[1], r.id, 'session_removed', auth.uid(), old, txt);
  end loop;
  update visits set nurse_id = p_nurse, open_since = null where id = any(ids);
  update shift_claims set status = case when nurse_id = p_nurse then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now()
    where visit_id = any(ids) and status = 'pending';
  insert into visit_events (visit_id, request_id, type, actor_id, target_nurse, note)
  values (ids[1], r.id, 'nurse_changed', auth.uid(), p_nurse, txt);
  return array_length(ids, 1);
end $$;

-- ---------- open sessions to the nurses ----------
create or replace function open_sessions(p_visit uuid, p_scope text default 'one', p_note text default null)
returns int language plpgsql security definer set search_path = public as $$
declare ids uuid[]; r requests; p patients; old uuid; txt text; n record; sent int := 0; removed uuid[];
begin
  if not is_staff() then raise exception 'Only management'; end if;
  select array_agg(id) into ids from sessions_scope(p_visit, p_scope);
  if ids is null then raise exception 'مفيش جلسات لسه مابدأتش هنا'; end if;
  select r2.* into r from requests r2 join visits v2 on v2.request_id = r2.id where v2.id = p_visit;
  select * into p from patients where id = r.patient_id;
  txt := sessions_text(ids);
  for old in select distinct nurse_id from visits where id = any(ids) and nurse_id is not null loop
    insert into visit_events (visit_id, request_id, type, actor_id, target_nurse, note)
    values (ids[1], r.id, 'session_removed', auth.uid(), old, txt);
  end loop;
  select array_agg(distinct nurse_id) into removed from visits where id = any(ids) and nurse_id is not null;
  update visits set nurse_id = null, open_since = now() where id = any(ids);
  -- every nurse who can take it and serves the area
  for n in
    select nu.id from nurses nu
    where nurse_can_take(nu.id, r.service_id)
      and (p.zone_id is null or p.zone_id = any(nu.zone_ids))
      and nu.id <> all(coalesce(removed, '{}'))          -- not the nurse who just dropped it
  loop
    insert into visit_events (visit_id, request_id, type, actor_id, target_nurse, note)
    values (ids[1], r.id, 'shift_open', auth.uid(), n.id, txt || coalesce(' · ' || nullif(trim(p_note), ''), ''));
    sent := sent + 1;
  end loop;
  return sent;
end $$;

-- nurse: open shifts I can take (no address until I am approved)
create or replace function my_open_shifts()
returns table (visit_id uuid, request_code int, service text, package text, starts_at timestamptz, ends_at timestamptz,
               zone text, district text, amount numeric, session_no smallint, sessions smallint, claimed text)
language sql stable security definer set search_path = public as $$
  select v.id, r.code, s.name_ar, pk.name_ar, v.starts_at, v.ends_at, z.name_ar, p.district,
         coalesce(v.nurse_amount, r.nurse_amount), v.session_no, r.sessions,
         (select c.status from shift_claims c where c.visit_id = v.id and c.nurse_id = current_nurse_id())
  from visits v
  join requests r on r.id = v.request_id
  join services s on s.id = r.service_id
  join patients p on p.id = r.patient_id
  left join zones z on z.id = p.zone_id
  left join packages pk on pk.id = r.package_id
  where v.nurse_id is null and v.open_since is not null and v.status in ('scheduled', 'confirmed')
    and v.starts_at > now() and r.status not in ('cancelled', 'completed')
    and nurse_can_take(current_nurse_id(), r.service_id)
  order by v.starts_at
  limit 60
$$;

-- nurse: "I'll take it"
create or replace function claim_shift(p_visit uuid)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := current_nurse_id(); v visits; r requests; busy text;
begin
  if me is null then raise exception 'Nurses only'; end if;
  select * into v from visits where id = p_visit for update;
  if v.id is null or v.nurse_id is not null or v.open_since is null then raise exception 'الشيفت ده اتاخد خلاص'; end if;
  select * into r from requests where id = v.request_id;
  if not nurse_can_take(me, r.service_id) then raise exception 'الشيفت ده مش مناسب لحسابك'; end if;
  busy := nurse_busy(me, v.starts_at, v.ends_at);
  if busy is not null then raise exception 'إنت %', busy; end if;
  insert into shift_claims (visit_id, nurse_id) values (p_visit, me)
    on conflict (visit_id, nurse_id) do update set status = 'pending', created_at = now();
  insert into visit_events (visit_id, request_id, type, target_nurse, note)
  values (v.id, r.id, 'shift_claimed', me, sessions_text(array[v.id]));
end $$;

create or replace function withdraw_claim(p_visit uuid)
returns void language sql security definer set search_path = public as $$
  update shift_claims set status = 'withdrawn' where visit_id = p_visit and nurse_id = current_nurse_id() and status = 'pending';
$$;

-- management: approve one claim (the others are turned down)
create or replace function decide_claim(p_claim uuid, p_ok boolean)
returns void language plpgsql security definer set search_path = public as $$
declare c shift_claims;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  select * into c from shift_claims where id = p_claim;
  if c.id is null or c.status <> 'pending' then raise exception 'الطلب ده اتقرر قبل كده'; end if;
  if p_ok then
    perform reassign_sessions(c.visit_id, c.nurse_id, 'one');
  else
    update shift_claims set status = 'rejected', decided_by = auth.uid(), decided_at = now() where id = p_claim;
  end if;
end $$;

-- ---------- renew a package for the next period, same nurse ----------
create or replace function renew_package(p_request uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare r requests; last_v visits; nid uuid; new_id uuid; nxt timestamptz;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  select * into r from requests where id = p_request;
  if r.package_id is null then raise exception 'الطلب ده مش باقة'; end if;
  if not exists (select 1 from packages where id = r.package_id and active) then raise exception 'الباقة دي اتوقفت، اختار باقة تانية'; end if;
  select * into last_v from visits where request_id = r.id and status <> 'cancelled' order by starts_at desc limit 1;
  nxt := coalesce(last_v.starts_at, r.scheduled_at) + make_interval(days => greatest(r.every_days, 1));
  if nxt < now() then
    nxt := date_trunc('day', now() at time zone 'Africa/Cairo') + interval '1 day'
           + ((r.scheduled_at at time zone 'Africa/Cairo')::time);
    nxt := nxt at time zone 'Africa/Cairo';
  end if;
  insert into requests (customer_id, patient_id, service_id, source, partner_id, scheduled_at, urgent, admin_note, package_id, terms_accepted_at)
  values (r.customer_id, r.patient_id, r.service_id, 'admin', r.partner_id, nxt, false,
          coalesce(r.admin_note, '') || case when r.admin_note is null then '' else ' · ' end || 'تجديد طلب #' || r.code, r.package_id, r.terms_accepted_at)
  returning id into new_id;
  -- the nurse who did most of the last period
  select nurse_id into nid from visits where request_id = r.id and nurse_id is not null and status <> 'cancelled'
    group by nurse_id order by count(*) desc limit 1;
  if nid is not null and nurse_can_take(nid, r.service_id) then
    perform send_offer(new_id, nid, 'تجديد طلب #' || r.code || ' لنفس الحالة');
  end if;
  return new_id;
end $$;

-- ---------- notifications: the right nurse, no address before assignment ----------
do $$
declare src text;
begin
  select pg_get_functiondef('public.notify_visit_event()'::regprocedure) into src;
  if position('target_nurse' in src) = 0 then
    src := replace(src, 'select * into n from nurses where id = coalesce(v.nurse_id, o.nurse_id);',
                        'select * into n from nurses where id = coalesce(new.target_nurse, v.nurse_id, o.nurse_id);');
    src := replace(src, '''offer_reminder'', ''offer_expired'');',
                        '''offer_reminder'', ''offer_expired'', ''shift_open'', ''shift_claimed'', ''session_removed'');');
    if position('target_nurse' in src) = 0 or position('shift_open' in src) = 0 then raise exception 'notify_visit_event: anchors not found'; end if;
    execute src;
  end if;
end $$;

-- ---------- grants ----------
revoke all on function reassign_sessions(uuid, uuid, text), open_sessions(uuid, text, text), decide_claim(uuid, boolean), renew_package(uuid) from public, anon;
grant execute on function reassign_sessions(uuid, uuid, text), open_sessions(uuid, text, text), decide_claim(uuid, boolean), renew_package(uuid) to authenticated, service_role;
revoke all on function my_open_shifts(), claim_shift(uuid), withdraw_claim(uuid) from public, anon;
grant execute on function my_open_shifts(), claim_shift(uuid), withdraw_claim(uuid) to authenticated;
revoke all on function nurse_can_take(uuid, smallint), nurse_busy(uuid, timestamptz, timestamptz, uuid[]), sessions_scope(uuid, text), sessions_text(uuid[]) from public, anon;
