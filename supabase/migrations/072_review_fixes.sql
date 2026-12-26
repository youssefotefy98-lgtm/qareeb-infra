-- Fixes from the December code review. Each part has its checks in tests/sql/89_review_fixes.sql

-- changes one part of a live function and stops when that part is not there, so nothing is skipped in silence
create or replace function pg_temp.patch(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare src text := pg_get_functiondef(p_fn);
begin
  if position(p_from in src) = 0 then raise exception '%: anchor not found: %', p_fn, left(p_from, 60); end if;
  execute replace(src, p_from, p_to);
end $$;

-- ---------------------------------------------------------------------
-- 1. One nurse is never promised to two patients at the same time
-- ---------------------------------------------------------------------
-- every session of the request against the nurse's booked sessions, and (p_waiting) against requests they accepted
-- that still wait for confirmation. Confirming looks at booked sessions only: the first one confirmed wins.
create or replace function nurse_clash(p_nurse uuid, p_request uuid, p_waiting boolean default true) returns text
language sql stable security definer set search_path = public as $$
  with mine as (
    select r.scheduled_at + make_interval(days => i * greatest(r.every_days, 1)) as s, make_interval(mins => (sv.hours * 60)::int) as len
    from requests r join services sv on sv.id = r.service_id, generate_series(0, greatest(coalesce(r.sessions, 1), 1) - 1) i
    where r.id = p_request
  ), waiting as (
    select r.code, r.scheduled_at + make_interval(days => i * greatest(r.every_days, 1)) as s, make_interval(mins => (sv.hours * 60)::int) as len
    from offers o join requests r on r.id = o.request_id join services sv on sv.id = r.service_id,
      generate_series(0, greatest(coalesce(r.sessions, 1), 1) - 1) i
    where p_waiting and o.nurse_id = p_nurse and o.status = 'accepted' and r.status = 'nurse_accepted' and r.id <> p_request
  )
  select coalesce(
    (select b from (select s, nurse_busy(p_nurse, s, s + len) as b from mine) x where b is not null order by s limit 1),
    (select 'عنده موعد تاني ' || to_char(w.s at time zone 'Africa/Cairo', 'DD/MM الساعة HH24:MI') || ' (طلب #' || w.code || ' مستني التأكيد)'
     from waiting w join mine m on w.s < m.s + m.len and w.s + w.len > m.s order by w.s limit 1))
$$;
revoke all on function nurse_clash(uuid, uuid, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. An expired licence stops new work
-- ---------------------------------------------------------------------
create or replace function license_ok(p_nurse uuid, p_at timestamptz default now()) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select license_expires_on from nurses where id = p_nurse) >= (p_at at time zone 'Africa/Cairo')::date, true)
$$;
revoke all on function license_ok(uuid, timestamptz) from public, anon, authenticated;

select pg_temp.patch('nurse_can_take(uuid,smallint)', $a$n.status = 'approved'$a$, $a$n.status = 'approved' and license_ok(n.id)$a$);
select pg_temp.patch('suggest_nurses_internal(uuid,integer)', $a$join nurses n on n.status = 'approved'$a$,
  $a$join nurses n on n.status = 'approved' and license_ok(n.id, greatest(now(), r.local_at at time zone 'Africa/Cairo'))$a$);
select pg_temp.patch('auto_dispatch(uuid)',
  $a$(select nurse_busy(n.id, rq.scheduled_at, rq.scheduled_at + make_interval(mins => (sv.hours * 60)::int))
             from requests rq join services sv on sv.id = rq.service_id where rq.id = p_request) is null$a$,
  $a$nurse_clash(n.id, p_request) is null$a$);
select pg_temp.patch('send_offer(uuid,uuid,text)', $a$  update offers set status = 'withdrawn'$a$,
  $a$  if not license_ok(p_nurse, greatest(now(), (select scheduled_at from requests where id = p_request))) then
    raise exception 'ترخيص الممرض ده منتهي في ميعاد الزيارة. لازم يجدده ويتراجع الأول';
  end if;
  update offers set status = 'withdrawn'$a$);

-- a second tap on the same confirmation waits, then finds it already confirmed
select pg_temp.patch('confirm_move(uuid)', $a$select * into o from offers where id = p_offer;$a$, $a$select * into o from offers where id = p_offer for update;$a$);
select pg_temp.patch('confirm_move(uuid)', $a$  select * into s from services$a$,
  $a$  perform 1 from nurses where id = o.nurse_id for update;       -- two confirmations for one nurse wait for each other
  if nurse_clash(o.nurse_id, rq.id, false) is not null then
    raise exception 'مش ممكن تأكد عليه: %. سجّل اعتذاره واختار ممرض تاني', nurse_clash(o.nurse_id, rq.id, false);
  end if;
  if not license_ok(o.nurse_id, greatest(now(), rq.scheduled_at)) then
    raise exception 'ترخيص الممرض ده منتهي في ميعاد الزيارة. سجّل اعتذاره واختار ممرض تاني';
  end if;
  select * into s from services$a$);

-- the licence can be renewed from the app in its last 30 days or after it ended; management reviews it again
create or replace function my_license_due() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select license_expires_on <= (now() at time zone 'Africa/Cairo')::date + 30 from nurses where id = current_nurse_id()), false)
$$;
revoke all on function my_license_due() from public, anon;
grant execute on function my_license_due() to authenticated, service_role;
select pg_temp.patch('submit_my_docs(text,date)', $a$where id = nid and docs_status <> 'approved'$a$,
  $a$where id = nid and (docs_status <> 'approved' or (my_license_due() and p_license_expires_on > n.license_expires_on))$a$);

-- ---------------------------------------------------------------------
-- 3. A nurse who accepted can still say sorry before management confirms
-- ---------------------------------------------------------------------
select pg_temp.patch('apply_offer_reply(uuid,boolean,text)',
  $a$  if o.status <> 'sent' then raise exception 'الطلب ده مش مستني رد دلوقتي'; end if;
  if p_available then$a$,
  $a$  if o.status in ('accepted', 'confirmed') and not p_available then
    if exists (select 1 from requests where id = o.request_id and status = 'nurse_accepted') then
      update offers set status = 'declined', responded_at = now() where id = p_offer;
      update requests set status = 'new' where id = o.request_id;
      if o.sent_by is null then others := dispatch_next(o.request_id) > 0; end if;
      insert into visit_events (request_id, offer_id, type, actor_id, note)
      values (o.request_id, o.id, 'nurse_declined', auth.uid(), p_note);   -- management always hears about this one
      return;
    end if;
    raise exception 'الطلب اتأكد عليك خلاص. لو مش هتقدر تروح بلّغ الإدارة من الزيارة نفسها';
  end if;
  if o.status <> 'sent' then raise exception 'الطلب ده مش مستني رد دلوقتي'; end if;
  if p_available then
    perform 1 from nurses where id = o.nurse_id for update;
    if nurse_clash(o.nurse_id, o.request_id) is not null then
      raise exception 'مش هينفع، الميعاد متعارض: %', nurse_clash(o.nurse_id, o.request_id);
    end if;$a$);

-- ---------------------------------------------------------------------
-- 4. Visits and alerts stay on the to-do list until someone closes them
-- ---------------------------------------------------------------------
select pg_temp.patch('admin_queue()', $a$'nurse_late') and e.at > now() - interval '24 hours'$a$,
  $a$'nurse_late') and (e.type::text <> 'nurse_late' or e.at > now() - interval '24 hours')$a$);
select pg_temp.patch('admin_queue()', $a$and v.starts_at between now() - interval '12 hours' and now() + make_interval(mins => setting_int('not_moving_alert_minutes', 30))$a$,
  $a$and v.starts_at <= now() + make_interval(mins => setting_int('not_moving_alert_minutes', 30))
    union all
    -- the nurse went, and two hours after the end the visit is still open: no report, no invoice, no pay
    select 'not_closed', 2, v.request_id, v.code, v.patient, v.nurse, v.nurse_phone, v.ends_at, v.id::text from v
    where v.status in ('on_the_way', 'arrived', 'started', 'handed_over') and v.ends_at < now() - interval '2 hours'
    union all
    select 'license', case when n.license_expires_on < today then 2 else 1 end, null, null, n.full_name, to_char(n.license_expires_on, 'YYYY-MM-DD'), n.phone, n.license_expires_on::timestamptz, n.id::text
    from nurses n where n.status = 'approved' and n.docs_status = 'approved' and n.license_expires_on <= today + 30$a$);
select pg_temp.patch('admin_queue()', $a$and v.nurse_id is null and v.starts_at between now() - interval '12 hours' and now() + interval '3 days'$a$,
  $a$and v.nurse_id is null and v.starts_at <= now() + interval '3 days'$a$);

-- "it was done" is complete_visit, which management may call. This is the other answer: the session never happened.
-- One session of a package only; a request with nothing done is cancelled as a whole, which also works out the refund.
create or replace function mark_visit_missed(p_visit uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v visits;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  select * into v from visits where id = p_visit for update;
  if v.id is null then raise exception 'Visit not found'; end if;
  if v.status not in ('scheduled', 'confirmed', 'on_the_way') or v.starts_at > now() then raise exception 'الجلسة دي مش ينفع تتسجل إنها ماحصلتش'; end if;
  if not exists (select 1 from visits where request_id = v.request_id and id <> v.id and status not in ('cancelled', 'no_show')) then
    raise exception 'مفيش جلسات تانية في الطلب ده. الغي الطلب نفسه عشان فلوس العميل تتحسب صح';
  end if;
  update visits set status = 'no_show' where id = v.id;
  if not exists (select 1 from visits where request_id = v.request_id and status not in ('completed', 'cancelled', 'no_show')) then
    update requests set status = 'completed' where id = v.request_id and status not in ('completed', 'cancelled');
  end if;
end $$;
revoke all on function mark_visit_missed(uuid) from public, anon;
grant execute on function mark_visit_missed(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 5. Money confirmed after a cancellation goes back on the refund list
-- ---------------------------------------------------------------------
-- what the customer still owed at the moment of cancelling (a trip fee, or sessions already done)
alter table requests add column if not exists cancel_owes numeric(10,2) not null default 0;
create or replace function note_cancel_owes() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.cancel_owes := coalesce((refund_quote(new.id, coalesce(new.cancelled_by, 'customer')) ->> 'owes')::numeric, 0);
  return new;
end $$;
revoke all on function note_cancel_owes() from public, anon, authenticated;
drop trigger if exists requests_cancel_owes on requests;
create trigger requests_cancel_owes before update of status on requests for each row
  when (new.status = 'cancelled' and old.status is distinct from new.status) execute function note_cancel_owes();

create or replace function refund_late_payment() returns trigger language plpgsql security definer set search_path = public as $$
declare r requests; back numeric;
begin
  if tg_op = 'UPDATE' and old.status = 'confirmed' then return new; end if;
  select * into r from requests where id = new.request_id for update;
  if r.status <> 'cancelled' then return new; end if;
  back := greatest(0, new.amount - r.cancel_owes);
  update requests set cancel_owes = greatest(0, cancel_owes - new.amount), refund_due = coalesce(refund_due, 0) + back where id = r.id;
  if back > 0 then insert into visit_events (request_id, type, actor_id, note) values (r.id, 'refund_due', auth.uid(), back::text); end if;
  return new;
end $$;
revoke all on function refund_late_payment() from public, anon, authenticated;
drop trigger if exists payments_after_cancel on payments;
create trigger payments_after_cancel after insert or update of status on payments for each row
  when (new.status = 'confirmed' and new.kind = 'payment') execute function refund_late_payment();
-- "we received it, the rest after the visit" makes no sense on a cancelled request: the refund message covers it
select pg_temp.patch('review_payment(uuid,boolean,text,numeric)', $a$  insert into visit_events (request_id, type, actor_id, note)$a$,
  $a$  if p_ok and (select status from requests where id = pm.request_id) = 'cancelled' then return; end if;
  insert into visit_events (request_id, type, actor_id, note)$a$);

-- ---------------------------------------------------------------------
-- 6. Nurse pay: every visit and every pound of cash is counted once
-- ---------------------------------------------------------------------
-- the payout a visit or a cash payment was settled in
alter table visits add column if not exists payout_id uuid references payouts(id) on delete set null;
alter table payments add column if not exists payout_id uuid references payouts(id) on delete set null;
update visits v set payout_id = p.id from payouts p
  where p.status = 'paid' and v.payout_id is null and v.status = 'completed' and v.nurse_id = p.nurse_id
    and (v.starts_at at time zone 'Africa/Cairo')::date between p.period_start and p.period_end;
update payments m set payout_id = (select p.id from payouts p join visits v on v.payout_id = p.id
    where p.status = 'paid' and v.request_id = m.request_id and v.nurse_id = m.collected_by_nurse order by p.period_start limit 1)
  where m.collected_by_nurse is not null and m.status = 'confirmed' and m.payout_id is null;

-- the two weeks something is paid in: its own, or the current ones when its own were already paid without it
create or replace function pay_cycle(p_nurse uuid, p_payout uuid, p_day date) returns date
language sql stable security definer set search_path = public as $$
  select coalesce((select period_start from payouts where id = p_payout and status = 'paid'),
    case when exists (select 1 from payouts where nurse_id = p_nurse and status = 'paid' and period_start = (cycle_bounds(p_day)).cycle_start)
         then greatest((cycle_bounds()).cycle_start, (cycle_bounds(p_day)).cycle_start) else (cycle_bounds(p_day)).cycle_start end)
$$;
revoke all on function pay_cycle(uuid, uuid, date) from public, anon, authenticated;

create or replace function generate_payouts(p_day date default null) returns integer
language plpgsql security definer set search_path = public as $$
declare b record; n int := 0; g record; pid uuid; days int := setting_int('payout_cycle_days', 14);
begin
  if not is_staff() and current_user not in ('postgres', 'supabase_admin') then raise exception 'Only management'; end if;
  perform pg_advisory_xact_lock(hashtext('generate_payouts'));
  select * into b from cycle_bounds(p_day);
  -- open ones are worked out again from the start
  update visits set payout_id = null where payout_id in (select id from payouts where status = 'open');
  update payments set payout_id = null where payout_id in (select id from payouts where status = 'open');
  update payouts set gross = 0, deductions = 0 where status = 'open';
  for g in
    select nurse_id, cycle, sum(pay) as gross, sum(cash) as cash, array_agg(id) filter (where kind = 'v') as vs, array_agg(id) filter (where kind = 'p') as ps
    from (
      select 'v' as kind, v.id, v.nurse_id, coalesce(v.nurse_amount, r.nurse_amount, 0) as pay, 0::numeric as cash,
             pay_cycle(v.nurse_id, null, (v.starts_at at time zone 'Africa/Cairo')::date) as cycle
      from visits v join requests r on r.id = v.request_id
      where v.status = 'completed' and v.payout_id is null and v.nurse_id is not null
      union all
      select 'p', m.id, m.collected_by_nurse, 0, case when m.kind = 'refund' then -m.amount else m.amount end,
             pay_cycle(m.collected_by_nurse, null, (coalesce(m.reviewed_at, m.created_at) at time zone 'Africa/Cairo')::date)
      from payments m where m.collected_by_nurse is not null and m.status = 'confirmed' and m.payout_id is null
    ) x where cycle <= b.cycle_start group by nurse_id, cycle
  loop
    insert into payouts (nurse_id, period_start, period_end, gross, deductions)
    values (g.nurse_id, g.cycle, g.cycle + days - 1, g.gross, g.cash)
    on conflict (nurse_id, period_start) do update set gross = excluded.gross, deductions = excluded.deductions where payouts.status = 'open'
    returning id into pid;
    if pid is null then continue; end if;      -- these two weeks are paid: it waits for the next ones
    update visits set payout_id = pid where id = any(g.vs);
    update payments set payout_id = pid where id = any(g.ps);
    n := n + 1; pid := null;
  end loop;
  delete from payouts where status = 'open' and gross = 0 and deductions = 0 and bonuses = 0;
  return n;
end $$;

-- the nurse's own screens count the same way
select pg_temp.patch('my_summary()', $a$(v.starts_at at time zone 'Africa/Cairo')::date between cs and cs + days - 1$a$,
  $a$pay_cycle(v.nurse_id, v.payout_id, (v.starts_at at time zone 'Africa/Cairo')::date) = cs$a$);
select pg_temp.patch('my_earnings()', $a$(v.starts_at at time zone 'Africa/Cairo')::date between c.cycle_start and c.cycle_end$a$,
  $a$pay_cycle(v.nurse_id, v.payout_id, (v.starts_at at time zone 'Africa/Cairo')::date) = c.cycle_start$a$);
select pg_temp.patch('my_earnings()', $a$pm.collected_by_nurse = d.nurse_id and pm.status = 'confirmed'$a$,
  $a$pm.collected_by_nurse = d.nurse_id and pm.status = 'confirmed'
             and pay_cycle(d.nurse_id, pm.payout_id, (coalesce(pm.reviewed_at, pm.created_at) at time zone 'Africa/Cairo')::date) = (select cycle_start from c)$a$);

-- ---------------------------------------------------------------------
-- 7. A reading is never saved empty
-- ---------------------------------------------------------------------
select pg_temp.patch('submit_visit_report(uuid,jsonb,jsonb,text,text[],patient_condition,text)', $a$  insert into shift_reports$a$,
  $a$  if exists (select 1 from jsonb_each(coalesce(p_vitals, '{}')) x where jsonb_typeof(x.value) = 'null') then
    raise exception 'فيه قياس مش مكتوب صح. راجع الأرقام وابعت التقرير تاني';
  end if;
  insert into shift_reports$a$);
