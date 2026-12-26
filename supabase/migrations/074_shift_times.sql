-- =========================================================
-- 074: when each service really started and ended
--
-- 1. Every visit keeps the time the nurse pressed "start" and the time she closed it.
-- 2. A 12 or 24-hour shift is due to end its full hours after the real start, not after the booked time.
--    ends_at stays the booked time: rosters and clashes are worked out from it.
-- 3. A shift closed before its hours are up needs a reason, and stays on management's list until someone has seen it.
--    Pay does not change by itself.
-- 4. The nurse is told when the hours are up; half an hour later an open shift is on management's list.
-- 5. Days of a package back to back with the same nurse: she closes one and carries on with the next without leaving.
-- 6. Management can correct the times when a nurse forgot to press.
-- =========================================================

create or replace function pg_temp.patch(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare src text := pg_get_functiondef(p_fn);
begin
  if position(p_from in src) = 0 then raise exception '%: anchor not found: %', p_fn, left(p_from, 60); end if;
  execute replace(src, p_from, p_to);
end $$;

alter type visit_event_type add value if not exists 'shift_early';
alter type visit_event_type add value if not exists 'shift_time_up';
alter type visit_event_type add value if not exists 'times_edited';

insert into settings (key, value) values ('shift_early_minutes', '15') on conflict (key) do nothing;

alter table visits
  add column if not exists started_at      timestamptz,
  add column if not exists ended_at        timestamptz,
  add column if not exists due_at          timestamptz,     -- shifts only: the real start plus the full hours
  add column if not exists end_reason      text check (end_reason in ('family', 'hospital', 'replaced', 'nurse', 'other')),
  add column if not exists end_note        text,
  add column if not exists early_seen_at   timestamptz,
  add column if not exists early_seen_by   uuid references profiles(id),
  add column if not exists time_up_sent_at timestamptz;

-- visits before this version: the times are in the log. One closed by management has no known end.
update visits v set started_at = e.at
  from (select visit_id, max(at) as at from visit_events where type = 'started' group by visit_id) e
  where e.visit_id = v.id and v.started_at is null and v.status in ('started', 'handed_over', 'completed');
update visits v set ended_at = e.at
  from (select x.visit_id, max(x.at) as at from visit_events x join visits y on y.id = x.visit_id join nurses n on n.id = y.nurse_id
        where x.type = 'completed' and x.actor_id = n.profile_id group by x.visit_id) e
  where e.visit_id = v.id and v.ended_at is null and v.status = 'completed' and v.started_at < e.at;
update visits v set due_at = v.started_at + make_interval(mins => (s.hours * 60)::int)
  from requests r join services s on s.id = r.service_id
  where r.id = v.request_id and v.started_at is not null and v.due_at is null and s.kind in ('shift_12', 'shift_24');

-- the length of a shift, or null for a short visit
create or replace function shift_length(p_visit uuid) returns interval
language sql stable security definer set search_path = public as $$
  select make_interval(mins => (s.hours * 60)::int) from visits v join requests r on r.id = v.request_id join services s on s.id = r.service_id
  where v.id = p_visit and s.kind in ('shift_12', 'shift_24')
$$;
revoke all on function shift_length(uuid) from public, anon, authenticated;

-- ---------- Start ----------
select pg_temp.patch('nurse_step(uuid,visit_event_type,double precision,double precision,text)',
  $a$eta_at = case when p_step = 'on_the_way' then v_eta else eta_at end$a$,
  $a$eta_at = case when p_step = 'on_the_way' then v_eta else eta_at end,
                    started_at = case when p_step = 'started' then now() else started_at end,
                    due_at = case when p_step = 'started' then now() + shift_length(p_visit) else due_at end$a$);

-- ---------- End ----------
-- dropped first: two versions of one name would make the call ambiguous. A page opened before the update still closes short visits and full shifts.
drop function complete_visit(uuid);
create function complete_visit(p_visit uuid, p_end_reason text default null, p_end_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v visits; on_time boolean; by_nurse boolean; early boolean; v_end timestamptz; label text;
begin
  select * into v from visits where id = p_visit for update;
  if v.id is null then raise exception 'Visit not found'; end if;
  by_nurse := v.nurse_id is not null and v.nurse_id is not distinct from current_nurse_id();
  if not (is_staff() or by_nurse) then
    raise exception 'Only the assigned nurse or management can close this visit';
  end if;
  if v.status = 'completed' then return; end if;
  early := by_nurse and v.due_at is not null and now() < v.due_at - make_interval(mins => setting_int('shift_early_minutes', 15));
  if not is_staff() then
    if v.status not in ('started', 'handed_over') then raise exception 'الزيارة لازم تكون بدأت قبل ما تتقفل'; end if;
    if not exists (select 1 from shift_reports where visit_id = p_visit) then raise exception 'اكتب تقرير الزيارة الأول'; end if;
    if early and p_end_reason is null then
      raise exception 'الشيفت لسه ماكملش وقته (بيخلص %). اختار سبب الإنهاء بدري. لو مش ظاهر قدامك حدّث الصفحة', cairo_clock(v.due_at);
    end if;
  end if;
  if early and p_end_reason is not null then
    label := case p_end_reason when 'family' then 'الأهل طلبوا كده' when 'hospital' then 'المريض اتنقل المستشفى' when 'replaced' then 'ممرض تاني استلم'
                               when 'nurse' then 'ظرف عند الممرض' when 'other' then 'سبب تاني' end;
    if label is null then raise exception 'اختار سبب الإنهاء بدري'; end if;
    if p_end_reason = 'other' and coalesce(trim(p_end_note), '') = '' then raise exception 'اكتب سبب الإنهاء بدري'; end if;
  end if;
  -- management closes after the fact: the end is the booked one at the latest, and unknown when the start was never pressed
  v_end := case when by_nurse then now() when v.started_at is null then null
                else greatest(v.started_at, least(now(), coalesce(v.due_at, v.ends_at))) end;
  update visits set status = 'completed', ended_at = v_end,
    end_reason = case when label is not null then p_end_reason end,
    end_note = case when label is not null then left(nullif(trim(p_end_note), ''), 300) end
    where id = p_visit;
  insert into visit_events (visit_id, request_id, type, actor_id) values (p_visit, v.request_id, 'completed', auth.uid());
  if label is not null then
    insert into visit_events (visit_id, request_id, type, actor_id, note)
    values (p_visit, v.request_id, 'shift_early', auth.uid(),
            'اشتغل ' || trim_scale(round(extract(epoch from v_end - v.started_at) / 3600, 1)) || ' من '
            || trim_scale(round(extract(epoch from v.due_at - v.started_at) / 3600, 1)) || ' ساعة (من ' || cairo_clock(v.started_at) || ' لحد ' || cairo_clock(v_end) || '). السبب: '
            || label || coalesce(': ' || left(nullif(trim(p_end_note), ''), 300), ''));
  end if;
  on_time := coalesce(v.late_minutes, 0) <= 10;
  perform award_points(v.nurse_id, case when on_time then 'on_time_complete' else 'late' end, case when on_time then 5 else -5 end, p_visit);
  if not exists (select 1 from visits where request_id = v.request_id and status not in ('completed', 'cancelled', 'no_show')) then
    update requests set status = 'completed' where id = v.request_id and status <> 'completed';
  end if;
end $$;
revoke all on function complete_visit(uuid, text, text) from public, anon;
grant execute on function complete_visit(uuid, text, text) to authenticated, service_role;

create or replace function close_shift_early(p_visit uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Only management'; end if;
  update visits set early_seen_at = now(), early_seen_by = auth.uid() where id = p_visit and end_reason is not null and early_seen_at is null;
end $$;
revoke all on function close_shift_early(uuid) from public, anon;
grant execute on function close_shift_early(uuid) to authenticated, service_role;

create or replace function set_visit_times(p_visit uuid, p_start timestamptz, p_end timestamptz default null) returns void
language plpgsql security definer set search_path = public as $$
declare v visits;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  select * into v from visits where id = p_visit for update;
  if v.id is null then raise exception 'Visit not found'; end if;
  if v.status not in ('started', 'handed_over', 'completed') then raise exception 'الوقت بيتعدّل بعد ما الزيارة تبدأ'; end if;
  if p_start is null or p_start > now() then raise exception 'اكتب وقت بداية صحيح'; end if;
  if v.status = 'completed' and p_end is null then raise exception 'اكتب وقت النهاية'; end if;
  if v.status <> 'completed' then p_end := null; end if;
  if p_end <= p_start or p_end > now() then raise exception 'وقت النهاية لازم يكون بعد البداية ومايعديش دلوقتي'; end if;
  if abs(extract(epoch from p_start - v.starts_at)) > 86400 or p_end - p_start > interval '48 hours' then raise exception 'الوقت بعيد عن ميعاد الزيارة، راجع التاريخ'; end if;
  update visits set started_at = p_start, ended_at = p_end, due_at = p_start + shift_length(p_visit) where id = p_visit;
  insert into visit_events (visit_id, request_id, type, actor_id, note)
  values (p_visit, v.request_id, 'times_edited', auth.uid(),
          'من ' || cairo_clock(p_start) || coalesce(' لحد ' || cairo_clock(p_end), '')
          || coalesce('، وكان من ' || cairo_clock(v.started_at) || coalesce(' لحد ' || cairo_clock(v.ended_at), ''), ''));
end $$;
revoke all on function set_visit_times(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function set_visit_times(uuid, timestamptz, timestamptz) to authenticated, service_role;

-- ---------- The next day of a package, same nurse, without leaving ----------
-- the shift she has just closed with this patient, when this one follows it
create or replace function shift_before(p_visit uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select old.id
  from visits v join requests r on r.id = v.request_id
  join visits old on old.nurse_id = v.nurse_id and old.id <> v.id and old.starts_at < v.starts_at
  join requests ro on ro.id = old.request_id and ro.patient_id = r.patient_id
  where v.id = p_visit and v.status in ('scheduled', 'confirmed') and v.nurse_out_at is null and shift_length(v.id) is not null
    and v.starts_at between now() - interval '4 hours' and now() + interval '1 hour'
    and old.status = 'completed' and old.due_at is not null and old.end_reason is null and old.ended_at > now() - interval '1 hour'
    -- the one right before it, not an older one
    and not exists (select 1 from visits m join requests rm on rm.id = m.request_id and rm.patient_id = r.patient_id
      where m.nurse_id = v.nurse_id and m.starts_at > old.starts_at and m.starts_at < v.starts_at and m.status not in ('cancelled', 'no_show'))
  order by old.ended_at desc limit 1
$$;
revoke all on function shift_before(uuid) from public, anon, authenticated;

create or replace function continue_shift(p_visit uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v visits; b visits; len interval;
begin
  select * into v from visits where id = p_visit for update;
  if v.nurse_id is null or v.nurse_id is distinct from current_nurse_id() then raise exception 'الزيارة دي مش بتاعتك'; end if;
  select * into b from visits where id = shift_before(p_visit);
  if b.id is null then raise exception 'مش هينفع تكمل عليه على طول. سجّل "اتحركت" و"وصلت" زي أي زيارة'; end if;
  len := shift_length(p_visit);
  -- the few minutes spent on the report do not push every following day later
  update visits set status = 'started', started_at = b.ended_at, eta_at = null, problem_kind = null, problem_at = null,
    due_at = case when abs(extract(epoch from b.ended_at - v.starts_at)) <= setting_int('shift_early_minutes', 15) * 60 then v.starts_at else b.ended_at end + len
    where id = p_visit;
  update requests set status = 'in_progress' where id = v.request_id and status = 'confirmed';
  insert into visit_events (visit_id, request_id, type, actor_id, note) values (p_visit, v.request_id, 'started', auth.uid(), 'كمّل من الشيفت اللي قبله');
end $$;
revoke all on function continue_shift(uuid) from public, anon;
grant execute on function continue_shift(uuid) to authenticated;

-- she is with this patient already (or closed the last shift minutes ago): nobody asks why she has not set off
create or replace function nurse_already_there(p_visit uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select shift_before(p_visit) is not null and (select starts_at > now() - interval '30 minutes' from visits where id = p_visit)
    or exists (select 1 from visits v join requests r on r.id = v.request_id
      join visits x on x.nurse_id = v.nurse_id and x.id <> v.id and x.status in ('started', 'handed_over') and x.due_at is not null
      join requests rx on rx.id = x.request_id and rx.patient_id = r.patient_id
      where v.id = p_visit and v.starts_at between x.due_at - interval '4 hours' and x.due_at + interval '1 hour')
$$;
revoke all on function nurse_already_there(uuid) from public, anon, authenticated;

-- ---------- Timers ----------
select pg_temp.patch('run_visit_timers()', $a$      and starts_at <= now() + make_interval(mins => setting_int('visit_reminder_minutes', 60))$a$,
  $a$      and starts_at <= now() + make_interval(mins => setting_int('visit_reminder_minutes', 60))
      and not nurse_already_there(id)$a$);
select pg_temp.patch('run_visit_timers()', $a$      and starts_at > now() - interval '3 hours'$a$,
  $a$      and starts_at > now() - interval '3 hours'
      and not nurse_already_there(id)$a$);
select pg_temp.patch('run_visit_timers()', $a$'not_moving');
  end loop;$a$, $a$'not_moving');
  end loop;

  -- the hours are up: the nurse writes the report and closes
  for v in
    select * from visits
    where status in ('started', 'handed_over') and time_up_sent_at is null and due_at <= now() and due_at > now() - interval '3 hours'
    for update skip locked
  loop
    update visits set time_up_sent_at = now() where id = v.id;
    insert into visit_events (visit_id, request_id, type, note) values (v.id, v.request_id, 'shift_time_up', cairo_clock(v.started_at));
  end loop;$a$);

-- ---------- Management's list ----------
select pg_temp.patch('admin_queue()', $a$where v.status in ('scheduled', 'confirmed') and v.nurse_id is not null$a$,
  $a$where v.status in ('scheduled', 'confirmed') and v.nurse_id is not null and not nurse_already_there(v.id)$a$);
select pg_temp.patch('admin_queue()', $a$select 'not_closed', 2, v.request_id, v.code, v.patient, v.nurse, v.nurse_phone, v.ends_at, v.id::text from v
    where v.status in ('on_the_way', 'arrived', 'started', 'handed_over') and v.ends_at < now() - interval '2 hours'$a$,
  $a$select 'not_closed', 2, v.request_id, v.code, v.patient, v.nurse, v.nurse_phone, coalesce(v.due_at, v.ends_at), v.id::text from v
    where v.status in ('on_the_way', 'arrived', 'started', 'handed_over')
      and coalesce(v.due_at + interval '30 minutes', v.ends_at + interval '2 hours') < now()
    union all
    -- closed before the hours were up: pay and what the family is owed are for management to decide
    select 'shift_early', 2, v.request_id, v.code, v.patient,
           concat_ws(' · ', v.nurse, (select e.note from visit_events e where e.visit_id = v.id and e.type::text = 'shift_early' order by e.at desc limit 1)),
           v.nurse_phone, v.ended_at, v.id::text from v
    where v.end_reason is not null and v.early_seen_at is null$a$);

-- ---------- What the nurse and the family see ----------
drop function my_visits(boolean);
create function my_visits(p_include_recent boolean default false)
returns table (
  visit_id uuid, status visit_status, request_code int, service text, service_kind service_kind,
  starts_at timestamptz, ends_at timestamptz, patient_name text, age smallint, gender text,
  diagnosis text, allergies text, address text, lat double precision, lng double precision, zone text,
  amount numeric, note text, late_minutes int, customer_left numeric, cash_collected numeric,
  session_no smallint, sessions smallint,
  district text, distance_km numeric, leave_at timestamptz, eta_at timestamptz, door_code text, late_notices int,
  problem_kind text, problem_at timestamptz,
  started_at timestamptz, ended_at timestamptz, due_at timestamptz, early_minutes int, can_continue boolean)
language sql stable security definer set search_path = public as $$
  select b.*, p.district, d.km, b.starts_at - make_interval(mins => travel_minutes(d.km) + 10),
         v.eta_at, v.door_code, v.late_notices, v.problem_kind, v.problem_at,
         v.started_at, v.ended_at, v.due_at, setting_int('shift_early_minutes', 15), shift_before(v.id) is not null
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

select pg_temp.patch('public_track(uuid)', $a$'visit_status', cur.status,$a$,
  $a$'visit_status', cur.status, 'started_at', cur.started_at, 'ended_at', cur.ended_at, 'due_at', cur.due_at,$a$);
select pg_temp.patch('family_reports(uuid)', $a$v.session_no, v.starts_at, n.full_name$a$, $a$v.session_no, v.starts_at, v.started_at, v.ended_at, n.full_name$a$);
select pg_temp.patch('family_reports(uuid)', $a$'session_no', x.session_no,$a$, $a$'session_no', x.session_no, 'started_at', x.started_at, 'ended_at', x.ended_at,$a$);
