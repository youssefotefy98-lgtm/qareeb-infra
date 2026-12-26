-- =========================================================
-- 077: making sure the nurse shows up
--
-- 1. The day before, from noon, the nurse is asked to confirm each of tomorrow's visits. No answer after 3 hours: asked again.
--    Still none after 6 hours, or by 9 in the evening: management is told while there is time to find someone else.
-- 2. The reminder to set off goes 2 hours before (was 1), and management hears 1 hour before (was 30 minutes) if she has not.
-- 3. Whoever takes over a visit gets her own question and reminders, and a nurse who dropped out gets none.
-- 4. A nurse who broke down on the way, or at the door, can be replaced.
-- 5. Every time a nurse goes back on a visit is kept, and management says whether there was a good excuse. Without one the policy applies:
--    points, a pause from new requests, and a share of the visit's pay. The share is taken only from a nurse who accepted that clause
--    of the contract before it happened, and the clause is shown only once penalty_terms_live is switched on (after the lawyer's review).
-- =========================================================

create or replace function pg_temp.patch(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare src text := pg_get_functiondef(p_fn);
begin
  if position(p_from in src) = 0 then raise exception '%: anchor not found: %', p_fn, left(p_from, 60); end if;
  execute replace(src, p_from, p_to);
end $$;

alter type visit_event_type add value if not exists 'confirm_ask';
alter type visit_event_type add value if not exists 'confirm_reminder';
alter type visit_event_type add value if not exists 'shift_confirmed';
alter type visit_event_type add value if not exists 'not_confirmed';
alter type visit_event_type add value if not exists 'penalty';
alter type visit_event_type add value if not exists 'penalty_lifted';

insert into settings (key, value) values
  ('confirm_ask_hour', '12'), ('confirm_remind_minutes', '180'), ('confirm_alert_minutes', '360'),
  -- late: less than late_hours before the visit. second / third: that many times without an excuse within window_days
  ('dropout_policy', '{"window_days": 60, "late_hours": 12, "early_points": 10, "late_points": 25, "late_pause_days": 3, "no_show_points": 50, "second_pause_days": 7, "deduct_percent": 20}'),
  ('penalty_terms_live', 'false')
  on conflict (key) do nothing;
-- only where the old default is still in place
update settings set value = '120' where key = 'visit_reminder_minutes' and value = '60';
update settings set value = '60' where key = 'not_moving_alert_minutes' and value = '30';

alter table visits
  add column if not exists nurse_since         timestamptz,     -- when the present nurse got this visit
  add column if not exists confirm_asked_at    timestamptz,
  add column if not exists confirm_reminded_at timestamptz,
  add column if not exists confirm_alert_at    timestamptz,
  add column if not exists nurse_confirmed_at  timestamptz;
update visits set nurse_since = created_at where nurse_since is null;
alter table visits alter column nurse_since set default now();

-- ---------- Going back on a visit ----------
create table if not exists shift_dropouts (
  id            uuid primary key default gen_random_uuid(),
  visit_id      uuid not null references visits(id) on delete cascade,
  nurse_id      uuid not null references nurses(id) on delete cascade,
  kind          text not null check (kind in ('backed_out', 'no_show', 'replaced')),   -- she said so / she never went / management replaced her after the alert
  at            timestamptz not null default now(),
  starts_at     timestamptz not null,                                                  -- the visit's time when it happened
  was_confirmed boolean not null default false,                                        -- she had confirmed it the day before
  was_moving    boolean not null default false,                                        -- she had already set off
  reason        text check (reason in ('sick', 'family', 'transport', 'busy', 'other')),
  note          text,
  excused       boolean,                                                               -- null: management has not decided
  decided_by    uuid references profiles(id),
  decided_at    timestamptz,
  unique (visit_id, nurse_id)
);
create index if not exists shift_dropouts_nurse_idx on shift_dropouts (nurse_id, at desc);
alter table shift_dropouts enable row level security;
drop policy if exists shift_dropouts_staff on shift_dropouts;
create policy shift_dropouts_staff on shift_dropouts for select using (is_staff());
revoke all on shift_dropouts from public, anon, authenticated;
grant select on shift_dropouts to authenticated;
grant all on shift_dropouts to service_role;
drop trigger if exists shift_dropouts_audit on shift_dropouts;
create trigger shift_dropouts_audit after insert or update or delete on shift_dropouts for each row execute function audit_row();

create or replace function note_dropout(v visits, p_kind text, p_reason text default null, p_note text default null) returns void
language sql security definer set search_path = public as $$
  insert into shift_dropouts (visit_id, nurse_id, kind, starts_at, was_confirmed, was_moving, reason, note)
  select v.id, v.nurse_id, p_kind, v.starts_at, v.nurse_confirmed_at is not null, v.status in ('on_the_way', 'arrived'), p_reason, left(nullif(trim(p_note), ''), 300)
  where v.nurse_id is not null
  on conflict (visit_id, nurse_id) do nothing
$$;
revoke all on function note_dropout(visits, text, text, text) from public, anon, authenticated;

-- ---------- A new nurse, or a new time, starts from the beginning ----------
create or replace function fresh_assignment() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.nurse_id is distinct from old.nurse_id then
    new.nurse_since := now(); new.problem_kind := null; new.problem_at := null; new.late_notices := 0;
  end if;
  if new.nurse_id is distinct from old.nurse_id or new.starts_at is distinct from old.starts_at then
    new.confirm_asked_at := null; new.confirm_reminded_at := null; new.confirm_alert_at := null; new.nurse_confirmed_at := null;
    new.reminder_sent_at := null; new.not_moving_alert_at := null;
  end if;
  -- she said she could not, and went after all
  if old.nurse_out_at is not null and new.nurse_id is not distinct from old.nurse_id and new.status = 'on_the_way' and old.status <> 'on_the_way' then
    delete from shift_dropouts where visit_id = new.id and nurse_id = new.nurse_id and excused is null;
  end if;
  return new;
end $$;
revoke all on function fresh_assignment() from public, anon, authenticated;
drop trigger if exists visits_fresh_assignment on visits;
create trigger visits_fresh_assignment before update of nurse_id, starts_at, status on visits for each row execute function fresh_assignment();

-- ---------- Confirming ----------
-- the visits I was asked about and have not started yet
create or replace function my_confirmations()
returns table (visit_id uuid, request_code int, service text, starts_at timestamptz, ends_at timestamptz, district text, zone text,
               session_no smallint, sessions smallint, confirmed_at timestamptz)
language sql stable security definer set search_path = public as $$
  select v.id, r.code, s.name_ar, v.starts_at, v.ends_at, p.district, z.name_ar, v.session_no, r.sessions, v.nurse_confirmed_at
  from visits v join requests r on r.id = v.request_id join services s on s.id = r.service_id
  join patients p on p.id = r.patient_id left join zones z on z.id = p.zone_id
  where v.nurse_id = current_nurse_id() and v.status in ('scheduled', 'confirmed') and v.nurse_out_at is null
    and (v.confirm_asked_at is not null or v.nurse_confirmed_at is not null) and v.starts_at > now() and r.status not in ('cancelled', 'completed')
  order by v.starts_at
$$;
revoke all on function my_confirmations() from public, anon;
grant execute on function my_confirmations() to authenticated;

-- the nurse in the app, or management after a phone call
create or replace function confirm_shift(p_visit uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v visits; mine boolean;
begin
  select * into v from visits where id = p_visit for update;
  mine := v.nurse_id is not null and v.nurse_id is not distinct from current_nurse_id();
  if not (mine or is_staff()) then raise exception 'الزيارة دي مش بتاعتك'; end if;
  if v.nurse_id is null then raise exception 'الزيارة دي لسه من غير ممرض'; end if;
  if v.status not in ('scheduled', 'confirmed') then raise exception 'التأكيد بيتسجل قبل الحركة بس'; end if;
  if v.nurse_out_at is not null then raise exception 'اتسجل اعتذار عن الزيارة دي. كلم الإدارة لو الظروف اتغيرت'; end if;
  if v.nurse_confirmed_at is not null then return; end if;
  update visits set nurse_confirmed_at = now() where id = p_visit;
  insert into visit_events (visit_id, request_id, type, actor_id, note)
  values (p_visit, v.request_id, 'shift_confirmed', auth.uid(), case when not mine then 'بالتليفون' end);
end $$;
revoke all on function confirm_shift(uuid) from public, anon;
grant execute on function confirm_shift(uuid) to authenticated;

-- "I cannot come", with the reason. Everything else is what "I have a problem" already does
select pg_temp.patch('visit_problem(uuid,text,text)', $a$if p_kind = 'cannot_go' then perform mark_nurse_out(array[p_visit]);$a$,
  $a$if p_kind = 'cannot_go' then perform note_dropout(v, 'backed_out', null, p_note); perform mark_nurse_out(array[p_visit]);$a$);

create or replace function back_out(p_visit uuid, p_reason text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare label text;
begin
  label := case p_reason when 'sick' then 'تعب أو مرض' when 'family' then 'ظرف عائلي' when 'transport' then 'مشكلة في المواصلات' when 'busy' then 'ارتباط تاني' when 'other' then 'سبب تاني' end;
  if label is null then raise exception 'اختار السبب'; end if;
  if p_reason = 'other' and coalesce(trim(p_note), '') = '' then raise exception 'اكتب السبب'; end if;
  perform visit_problem(p_visit, 'cannot_go', label || coalesce('، ' || nullif(trim(p_note), ''), ''));
  update shift_dropouts set reason = p_reason, note = left(nullif(trim(p_note), ''), 300) where visit_id = p_visit and nurse_id = current_nurse_id() and excused is null;
end $$;
revoke all on function back_out(uuid, text, text) from public, anon;
grant execute on function back_out(uuid, text, text) to authenticated;

-- management: the time came and she never went. The family is told, and may cancel free of charge
create or replace function record_no_show(p_visit uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v visits;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  select * into v from visits where id = p_visit for update;
  if v.nurse_id is null or v.status not in ('scheduled', 'confirmed') or v.starts_at > now() then raise exception 'ده بيتسجل بعد الميعاد، لو الممرض ماتحركش خالص'; end if;
  insert into shift_dropouts (visit_id, nurse_id, kind, starts_at, was_confirmed) values (v.id, v.nurse_id, 'no_show', v.starts_at, v.nurse_confirmed_at is not null)
    on conflict (visit_id, nurse_id) do nothing;
  perform mark_nurse_out(array[p_visit]);
end $$;
revoke all on function record_no_show(uuid) from public, anon;
grant execute on function record_no_show(uuid) to authenticated;

-- ---------- The policy ----------
alter table nurses
  add column if not exists paused_until     timestamptz,                       -- no new requests until then
  add column if not exists paused_hold      boolean not null default false,    -- no new requests until management lifts it
  add column if not exists penalty_terms_at timestamptz;                       -- accepted the clause about taking a share of the pay
alter table shift_dropouts
  add column if not exists occurrence     smallint,                            -- which time within the window, this one included
  add column if not exists points_taken   int not null default 0,              -- what really left the balance: it never goes below zero
  add column if not exists points_listed  int not null default 0,
  add column if not exists pause_until    timestamptz,
  add column if not exists pause_hold     boolean not null default false,
  add column if not exists amount         numeric(10,2) not null default 0,    -- taken from the pay
  add column if not exists payout_id      uuid references payouts(id) on delete set null;

create or replace function nurse_paused(p_nurse uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select paused_hold or paused_until > now() from nurses where id = p_nurse), false)
$$;
revoke all on function nurse_paused(uuid) from public, anon, authenticated;
select pg_temp.patch('suggest_nurses_internal(uuid,integer)', $a$join nurses n on n.status = 'approved' and$a$, $a$join nurses n on n.status = 'approved' and not nurse_paused(n.id) and$a$);
select pg_temp.patch('nurse_can_take(uuid,smallint)', $a$n.status = 'approved' and$a$, $a$n.status = 'approved' and not nurse_paused(n.id) and$a$);
select pg_temp.patch('reassign_sessions(uuid,uuid,text)', $a$  if not nurse_can_take(p_nurse, r.service_id)$a$,
  $a$  if nurse_paused(p_nurse) then raise exception 'الممرض ده موقوف عن الطلبات الجديدة. ارفع الإيقاف الأول من متابعة الفريق'; end if;
  if not nurse_can_take(p_nurse, r.service_id)$a$);

-- the pause a nurse has is the longest of the ones still standing
create or replace function refresh_pause(p_nurse uuid) returns void language sql security definer set search_path = public as $$
  update nurses set paused_until = (select max(pause_until) from shift_dropouts where nurse_id = p_nurse and excused = false and pause_until > now()),
                    paused_hold = exists (select 1 from shift_dropouts where nurse_id = p_nurse and excused = false and pause_hold)
    where id = p_nurse
$$;
revoke all on function refresh_pause(uuid) from public, anon, authenticated;

create or replace function decide_dropout(p_id uuid, p_excused boolean) returns void
language plpgsql security definer set search_path = public as $$
declare d shift_dropouts; n nurses; pol jsonb; times int; late boolean; pts int; days int; hold boolean; cut numeric; req uuid; txt text;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  if p_excused is null then raise exception 'بعذر ولا من غير؟'; end if;
  select * into d from shift_dropouts where id = p_id;
  if d.id is null then raise exception 'مش موجود'; end if;
  select * into n from nurses where id = d.nurse_id for update;       -- two decisions on one nurse are counted one after the other
  select * into d from shift_dropouts where id = p_id for update;
  if d.excused is not distinct from p_excused then return; end if;
  select request_id into req from visits where id = d.visit_id;

  if p_excused then
    if exists (select 1 from payouts where id = d.payout_id and status = 'paid') then raise exception 'المبلغ اتخصم في حساب اتدفع خلاص. رجّعه للممرض بنفسك'; end if;
    update shift_dropouts set excused = true, decided_by = auth.uid(), decided_at = now(), occurrence = null,
      points_taken = 0, points_listed = 0, pause_until = null, pause_hold = false, amount = 0, payout_id = null where id = p_id;
    if d.points_listed > 0 then
      insert into points_ledger (nurse_id, reason, points, visit_id) values (d.nurse_id, 'dropout_excused', d.points_listed, d.visit_id);
      update nurses set points = points + d.points_taken where id = d.nurse_id;
    end if;
    perform refresh_pause(d.nurse_id);
    if d.excused = false then
      insert into visit_events (visit_id, request_id, type, actor_id, target_nurse, note)
      values (d.visit_id, req, 'penalty_lifted', auth.uid(), d.nurse_id, 'النقط رجعت' || case when d.amount > 0 then '، والخصم اتلغى' else '' end || '.');
    end if;
    return;
  end if;

  pol := (select value from settings where key = 'dropout_policy');
  times := 1 + (select count(*) from shift_dropouts x where x.nurse_id = d.nurse_id and x.id <> d.id and x.excused = false
                  and x.at between d.at - make_interval(days => (pol ->> 'window_days')::int) and d.at);
  late := d.kind <> 'no_show' and d.starts_at - d.at < make_interval(hours => (pol ->> 'late_hours')::int);
  pts := case when d.kind = 'no_show' then (pol ->> 'no_show_points')::int when late then (pol ->> 'late_points')::int else (pol ->> 'early_points')::int end;
  days := greatest(case when late then (pol ->> 'late_pause_days')::int else 0 end, case when times = 2 then (pol ->> 'second_pause_days')::int else 0 end);
  hold := d.kind = 'no_show' or times >= 3;
  cut := case when n.penalty_terms_at <= d.at
              then coalesce((select round(coalesce(v.nurse_amount, 0) * (pol ->> 'deduct_percent')::numeric / 100, 2) from visits v where v.id = d.visit_id), 0) else 0 end;

  update shift_dropouts set excused = false, decided_by = auth.uid(), decided_at = now(), occurrence = times, points_listed = pts, points_taken = least(pts, n.points),
    pause_until = case when days > 0 and not hold then now() + make_interval(days => days) end, pause_hold = hold, amount = cut where id = p_id;
  perform award_points(d.nurse_id, 'dropout', -pts, d.visit_id);
  perform refresh_pause(d.nurse_id);
  txt := 'ناقص ' || pts || case when pts <= 10 then ' نقط' else ' نقطة' end
    || case when hold then '، والطلبات الجديدة واقفة لحد ما الإدارة تكلمك'
            when days > 0 then '، والطلبات الجديدة واقفة ' || case when days = 7 then 'أسبوع' else days || ' أيام' end else '' end
    || case when cut > 0 then '، وخصم ' || trim_scale(cut) || ' ج من مستحقاتك' else '' end || '.';
  insert into visit_events (visit_id, request_id, type, actor_id, target_nurse, note) values (d.visit_id, req, 'penalty', auth.uid(), d.nurse_id, txt);
end $$;

-- after the call: back to receiving requests. The points and the amount stay
create or replace function lift_pause(p_nurse uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Only management'; end if;
  update shift_dropouts set pause_until = null, pause_hold = false where nurse_id = p_nurse and (pause_until is not null or pause_hold);
  perform refresh_pause(p_nurse);
end $$;
revoke all on function decide_dropout(uuid, boolean), lift_pause(uuid) from public, anon;
grant execute on function decide_dropout(uuid, boolean), lift_pause(uuid) to authenticated;

-- what the nurse sees: her pause, the clause, and what was taken in the current two weeks
create or replace function my_standing() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'paused_until', case when n.paused_until > now() then n.paused_until end, 'paused_hold', n.paused_hold,
    'terms_live', setting_bool('penalty_terms_live', false), 'terms_at', n.penalty_terms_at,
    'policy', (select value from settings where key = 'dropout_policy'),
    'taken', coalesce((select jsonb_agg(jsonb_build_object('code', r.code, 'starts_at', d.starts_at, 'amount', d.amount) order by d.decided_at)
      from shift_dropouts d join visits v on v.id = d.visit_id join requests r on r.id = v.request_id
      where d.nurse_id = n.id and d.excused = false and d.amount > 0
        and pay_cycle(n.id, d.payout_id, (d.decided_at at time zone 'Africa/Cairo')::date) = (select cycle_start from my_summary())), '[]'))
  from nurses n where n.id = current_nurse_id()
$$;
revoke all on function my_standing() from public, anon;
grant execute on function my_standing() to authenticated;

-- accepting the contract covers the clause when it is part of what was shown
create or replace function accept_contract() returns void
language plpgsql security definer set search_path = public as $$
declare nid uuid := current_nurse_id();
begin
  if nid is null then raise exception 'الحساب ده مش حساب ممرض'; end if;
  update nurses set contract_accepted_at = coalesce(contract_accepted_at, now()),
    penalty_terms_at = case when setting_bool('penalty_terms_live', false) then coalesce(penalty_terms_at, now()) else penalty_terms_at end where id = nid;
end $$;

-- the pay: what was taken is counted once, like the cash
select pg_temp.patch('generate_payouts(date)', $a$  update payouts set gross = 0, deductions = 0 where status = 'open';$a$,
  $a$  update shift_dropouts set payout_id = null where payout_id in (select id from payouts where status = 'open');
  update payouts set gross = 0, deductions = 0 where status = 'open';$a$);
select pg_temp.patch('generate_payouts(date)', $a$array_agg(id) filter (where kind = 'p') as ps$a$, $a$array_agg(id) filter (where kind = 'p') as ps, array_agg(id) filter (where kind = 'd') as ds$a$);
select pg_temp.patch('generate_payouts(date)', $a$m.status = 'confirmed' and m.payout_id is null
    ) x$a$, $a$m.status = 'confirmed' and m.payout_id is null
      union all
      select 'd', d.id, d.nurse_id, 0, d.amount, pay_cycle(d.nurse_id, null, (d.decided_at at time zone 'Africa/Cairo')::date)
      from shift_dropouts d where d.excused = false and d.amount > 0 and d.payout_id is null
    ) x$a$);
select pg_temp.patch('generate_payouts(date)', $a$    update payments set payout_id = pid where id = any(g.ps);$a$,
  $a$    update payments set payout_id = pid where id = any(g.ps);
    update shift_dropouts set payout_id = pid where id = any(g.ds);$a$);

-- ---------- Replacing a nurse who already set off ----------
create or replace function sessions_scope(p_visit uuid, p_scope text)
returns setof visits language sql stable security definer set search_path = public as $$
  select v2.* from visits v1 join visits v2 on v2.request_id = v1.request_id
  where v1.id = p_visit
    and (v2.status in ('scheduled', 'confirmed') or (v2.id = v1.id and v2.status in ('on_the_way', 'arrived')))
    and (v2.id = v1.id or (p_scope = 'rest' and v2.starts_at >= v1.starts_at))
  order by v2.starts_at
$$;
select pg_temp.patch('reassign_sessions(uuid,uuid,text)', $a$  update visits set nurse_id = p_nurse, open_since = null where id = any(ids);$a$,
  $a$  -- taken off a visit she should have been on her way to, or was
  for v in select * from visits where id = any(ids) and nurse_id <> p_nurse and (not_moving_alert_at is not null or status in ('on_the_way', 'arrived')) loop
    perform note_dropout(v, 'replaced');
  end loop;
  update visits set nurse_id = p_nurse, open_since = null, late_minutes = null,
                    status = case when status in ('on_the_way', 'arrived') then 'confirmed' else status end where id = any(ids);$a$);
select pg_temp.patch('open_sessions(uuid,text,text)', $a$  perform mark_nurse_out(ids);$a$,
  $a$  perform note_dropout(v, 'replaced') from visits v where v.id = any(ids) and (v.not_moving_alert_at is not null or v.status in ('on_the_way', 'arrived'));
  perform mark_nurse_out(ids);$a$);

-- ---------- Timers ----------
-- management is told she has not set off: an hour before; half an hour before when she got the visit only minutes ago
create or replace function should_have_moved(v visits) returns boolean
language sql stable security definer set search_path = public as $$
  select v.starts_at <= now() + make_interval(mins => setting_int('not_moving_alert_minutes', 60))
     and (v.nurse_since <= now() - interval '20 minutes' or v.starts_at <= now() + interval '30 minutes')
$$;
revoke all on function should_have_moved(visits) from public, anon, authenticated;

select pg_temp.patch('run_visit_timers()', $a$mins => setting_int('visit_reminder_minutes', 60))$a$,
  $a$mins => setting_int('visit_reminder_minutes', 120))
      and nurse_id is not null and nurse_out_at is null and nurse_since <= now() - interval '20 minutes'$a$);
select pg_temp.patch('run_visit_timers()', $a$      and starts_at <= now() + make_interval(mins => setting_int('not_moving_alert_minutes', 30))$a$,
  $a$      and nurse_id is not null and nurse_out_at is null and should_have_moved(visits)$a$);

-- p_now is only for the tests: what is asked depends on the hour of the day
create or replace function run_confirm_timers(p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = public as $$
declare v record; hr int := extract(hour from p_now at time zone 'Africa/Cairo'); day text;
begin
  if hr not between 9 and 21 then return; end if;      -- nobody is woken up for this
  for v in
    select x.* from visits x join requests r on r.id = x.request_id
    cross join lateral (select (((x.starts_at at time zone 'Africa/Cairo')::date - 1) + make_interval(hours => setting_int('confirm_ask_hour', 12))) at time zone 'Africa/Cairo' as ask_at) a
    where x.status in ('scheduled', 'confirmed') and r.status in ('confirmed', 'in_progress')
      and x.nurse_id is not null and x.nurse_out_at is null and x.confirm_asked_at is null and x.nurse_confirmed_at is null
      and a.ask_at <= p_now and x.starts_at > p_now + interval '3 hours' and x.nurse_since <= p_now - interval '20 minutes'
      -- she said yes to this very request after the hour of the question: that is her answer
      and not exists (select 1 from offers o where o.request_id = x.request_id and o.nurse_id = x.nurse_id and o.status in ('accepted', 'confirmed') and o.responded_at >= a.ask_at)
    for update of x skip locked
  loop
    day := case when (v.starts_at at time zone 'Africa/Cairo')::date = (p_now at time zone 'Africa/Cairo')::date then 'النهارده' else 'بكرة' end;
    update visits set confirm_asked_at = p_now where id = v.id;
    insert into visit_events (visit_id, request_id, type, note) values (v.id, v.request_id, 'confirm_ask', day || ' الساعة ' || cairo_clock(v.starts_at));
  end loop;

  for v in
    select * from visits
    where status in ('scheduled', 'confirmed') and nurse_out_at is null and nurse_confirmed_at is null and starts_at > p_now
      and confirm_asked_at <= p_now - make_interval(mins => setting_int('confirm_remind_minutes', 180)) and confirm_reminded_at is null and confirm_alert_at is null
    for update skip locked
  loop
    day := case when (v.starts_at at time zone 'Africa/Cairo')::date = (p_now at time zone 'Africa/Cairo')::date then 'النهارده' else 'بكرة' end;
    update visits set confirm_reminded_at = p_now where id = v.id;
    insert into visit_events (visit_id, request_id, type, note) values (v.id, v.request_id, 'confirm_reminder', day || ' الساعة ' || cairo_clock(v.starts_at));
  end loop;

  -- management: six hours without an answer, or at nine in the evening, or three hours before; never in the first hour
  for v in
    select * from visits
    where status in ('scheduled', 'confirmed') and nurse_out_at is null and nurse_confirmed_at is null and confirm_alert_at is null and starts_at > p_now
      and confirm_asked_at <= p_now - interval '1 hour'
      and (confirm_asked_at <= p_now - make_interval(mins => setting_int('confirm_alert_minutes', 360))
           or hr >= 21 or starts_at <= p_now + interval '3 hours' or (confirm_asked_at at time zone 'Africa/Cairo')::date < (p_now at time zone 'Africa/Cairo')::date)
    for update skip locked
  loop
    day := case when (v.starts_at at time zone 'Africa/Cairo')::date = (p_now at time zone 'Africa/Cairo')::date then 'النهارده' else 'بكرة' end;
    update visits set confirm_alert_at = p_now where id = v.id;
    insert into visit_events (visit_id, request_id, type, note) values (v.id, v.request_id, 'not_confirmed', day || ' الساعة ' || cairo_clock(v.starts_at));
  end loop;
end $$;
revoke all on function run_confirm_timers(timestamptz) from public, anon, authenticated;
select cron.schedule('qareeb-confirm', '*/5 * * * *', 'select public.run_confirm_timers();');

-- ---------- Management's list ----------
select pg_temp.patch('admin_queue()', $a$and v.starts_at <= now() + make_interval(mins => setting_int('not_moving_alert_minutes', 30))$a$,
  $a$and v.nurse_out_at is null and should_have_moved((select x from visits x where x.id = v.id))
    union all
    -- asked about tomorrow and never answered; an hour before, the line above takes over
    select 'not_confirmed', case when v.starts_at < now() + interval '12 hours' then 3 else 2 end, v.request_id, v.code, v.patient, v.nurse, v.nurse_phone, v.starts_at, v.id::text from v
    where v.status in ('scheduled', 'confirmed') and v.nurse_id is not null and v.nurse_out_at is null
      and v.confirm_alert_at is not null and v.nurse_confirmed_at is null and not should_have_moved((select x from visits x where x.id = v.id))$a$);
-- a problem the last nurse reported ends when another one takes the visit
select pg_temp.patch('admin_queue()', $a$(e.type::text <> 'nurse_late' or e.at > now() - interval '24 hours')$a$,
  $a$(e.type::text <> 'nurse_late' or e.at > now() - interval '24 hours')
      and (e.type::text = 'emergency' or v.nurse_since is null or e.at >= v.nurse_since)$a$);

create or replace function back_out_by(p_starts timestamptz) returns text language sql stable security definer set search_path = public as $$
  select case when t.at > now() then
    case (t.at at time zone 'Africa/Cairo')::date - (now() at time zone 'Africa/Cairo')::date when 0 then 'النهارده' when 1 then 'بكرة' else to_char(t.at at time zone 'Africa/Cairo', 'YYYY-MM-DD') end
      || ' الساعة ' || cairo_clock(t.at) end
  from (select p_starts - make_interval(hours => coalesce((select (value ->> 'late_hours')::int from settings where key = 'dropout_policy'), 12)) as at) t
$$;
revoke all on function back_out_by(timestamptz) from public, anon, authenticated;

-- the messages carry this visit's own time, not the first day of the package
select pg_temp.patch('notify_visit_event()', $a$'late_minutes', v.late_minutes)$a$,
  $a$'late_minutes', v.late_minutes, 'starts_at', to_char(v.starts_at at time zone 'Africa/Cairo', 'YYYY-MM-DD HH24:MI'), 'clock', cairo_clock(v.starts_at),
                        'minutes_left', round(extract(epoch from v.starts_at - now()) / 60)::int,
                        -- by when she must say she cannot come; null once it has passed
                        'back_out_by', back_out_by(v.starts_at))$a$);
-- a message about a penalty goes to someone who may no longer be on the visit: no address
select pg_temp.patch('notify_visit_event()', $a$'shift_claimed', 'session_removed')$a$, $a$'shift_claimed', 'session_removed', 'penalty', 'penalty_lifted')$a$);
