-- 076: card payment before the service, and nothing about the client's money in the nurse app
--   settings.card_on is the one switch. Off (until the company has an account with a payment company): everything is
--   collected as before, part of a quick visit up front and the rest after it, by transfer or cash.
--   On: every new request is paid in full by card before the nurse is confirmed (packages week by week, each ahead),
--   transfer details are no longer given out and nurses cannot record cash.
--   Requests whose price was already agreed keep the terms they were given.
--   In both cases the nurse app never receives what the client paid or owes.

create or replace function pg_temp.patch(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare src text := pg_get_functiondef(p_fn);
begin
  if position(p_from in src) = 0 then raise exception '%: anchor not found: %', p_fn, left(p_from, 60); end if;
  execute replace(src, p_from, p_to);
end $$;

-- ---------- 1. What is due before the service ----------
insert into settings (key, value) values ('card_on', 'false'::jsonb) on conflict (key) do nothing;
-- the fee kept when the nurse had already set off was "the deposit": same amount, its own name, since the deposit goes away with cards
insert into settings (key, value) select 'trip_fee', coalesce((select value from settings where key = 'deposit_default'), '100'::jsonb)
on conflict (key) do nothing;
select pg_temp.patch('refund_quote(uuid,text)', $a$setting_int('deposit_default', 100)$a$, $a$setting_int('trip_fee', 100)$a$);

-- the amount asked up front per service sat in the services list, which nurses and visitors can read: now in settings, management only
insert into settings (key, value)
  select 'deposit_by_service', coalesce((select jsonb_object_agg(id::text, deposit_amount) from services where deposit_amount is not null), '{}'::jsonb)
on conflict (key) do nothing;
create or replace function deposit_for(p_service smallint, p_total numeric, p_sessions smallint, p_every smallint, p_unit numeric)
returns numeric language sql stable security definer set search_path = public as $$
  select least(coalesce(p_total, 0), round(case
    when not setting_bool('payment_required', true) then 0
    when coalesce(p_sessions, 1) > 1 then coalesce(p_unit, 0) * least(p_sessions, ceil(7.0 / greatest(p_every, 1)))
    when setting_bool('card_on', false) then coalesce(p_total, 0)
    else coalesce((select (value ->> p_service::text)::numeric from settings where key = 'deposit_by_service'),
                  case when (select kind from services where id = p_service) = 'quick' then setting_int('deposit_default', 100) end,
                  p_total, 0) end))
$$;
create or replace function set_request_deposit() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.deposit_due := deposit_for(new.service_id, new.total, new.sessions, new.every_days, new.unit_price);
  return new;
end $$;
alter table services drop column if exists deposit_amount;

select pg_temp.patch('confirm_move(uuid)', 'العربون (% ج) لسه ماوصلش. أكّد التحويل الأول أو اعفيه من العربون',
                                           'الدفع المقدم (% ج) لسه ماوصلش. أكّد الدفع الأول، أو اسمح بالطلب من غير دفع مقدم');

-- ---------- 2. The nurse sees only their own pay ----------
-- the nurse types what the family handed over; a wrong amount is refused without saying what is owed
select pg_temp.patch('nurse_record_cash(uuid,numeric)', $a$raise exception 'المتبقي على العميل % ج بس', coalesce(r.total, 0) - r.paid_amount;$a$,
  $a$raise exception 'المبلغ ده أكبر من المطلوب من العميل. راجعه، ولو صح كلم الإدارة';$a$);
select pg_temp.patch('nurse_record_cash(uuid,numeric)', $a$select * into v from visits where id = p_visit;$a$,
  $a$if setting_bool('card_on', false) then raise exception 'الدفع كله لقريب بالفيزا. ماتستلمش كاش من العميل'; end if;
  select * into v from visits where id = p_visit;$a$);

drop function my_visits(boolean);
drop function my_visits_base(boolean);
create function my_visits(p_include_recent boolean default false)
returns table (
  visit_id uuid, status visit_status, request_code int, service text, service_kind service_kind,
  starts_at timestamptz, ends_at timestamptz, patient_name text, age smallint, gender text,
  diagnosis text, allergies text, address text, lat double precision, lng double precision, zone text,
  amount numeric, note text, late_minutes int, cash_collected numeric, cash_allowed boolean,
  session_no smallint, sessions smallint,
  district text, distance_km numeric, leave_at timestamptz, eta_at timestamptz, door_code text, late_notices int,
  problem_kind text, problem_at timestamptz,
  started_at timestamptz, ended_at timestamptz, due_at timestamptz, early_minutes int, can_continue boolean)
language sql stable security definer set search_path = public as $$
  select v.id, v.status, r.code, s.name_ar, s.kind,
         v.starts_at, v.ends_at, p.full_name, p.age, p.gender,
         p.diagnosis, p.allergies, p.address, p.lat, p.lng, z.name_ar,
         coalesce(v.nurse_amount, r.nurse_amount), r.admin_note, v.late_minutes,
         -- only what this nurse took in hand and recorded
         coalesce((select sum(pm.amount) from payments pm where pm.request_id = r.id and pm.collected_by_nurse = v.nurse_id and pm.status = 'confirmed' and pm.kind = 'payment'), 0),
         not setting_bool('card_on', false),
         v.session_no, r.sessions,
         p.district, d.km, v.starts_at - make_interval(mins => travel_minutes(d.km) + 10),
         v.eta_at, v.door_code, v.late_notices, v.problem_kind, v.problem_at,
         v.started_at, v.ended_at, v.due_at, setting_int('shift_early_minutes', 15), shift_before(v.id) is not null
  from visits v
  join requests r on r.id = v.request_id
  join services s on s.id = r.service_id
  join patients p on p.id = r.patient_id
  join nurses n on n.id = v.nurse_id
  left join zones z on z.id = p.zone_id
  cross join lateral (select km_between(n.home_lat, n.home_lng, p.lat, p.lng) as km) d
  where v.nurse_id = current_nurse_id()
    and (v.status not in ('completed', 'cancelled', 'no_show')
         or (p_include_recent and v.status = 'completed' and v.starts_at > now() - interval '7 days'))
    -- a package shows its next sessions, not all thirty at once
    and (v.status <> 'confirmed' or v.starts_at < now() + interval '3 days'
         or v.id = (select v3.id from visits v3 where v3.request_id = r.id and v3.status = 'confirmed' order by v3.starts_at limit 1))
  order by v.starts_at
$$;
revoke all on function my_visits(boolean) from public, anon;
grant execute on function my_visits(boolean) to authenticated;

-- ---------- 3. Card payments ----------
-- one row per try. The id is the order number the payment company sees; nothing about the patient is sent to them
create table if not exists card_ops (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references requests(id) on delete cascade,
  kind        text not null check (kind in ('charge', 'refund')),
  amount      numeric(10,2) not null check (amount > 0),
  status      text not null default 'open' check (status in ('open', 'done', 'failed')),
  ref         text,                                             -- the payment company's transaction number
  charge_id   uuid references card_ops(id) on delete cascade,   -- a refund: the payment it gives back
  note        text,
  created_by  uuid references profiles(id),
  created_at  timestamptz not null default now(),
  closed_at   timestamptz
);
create index if not exists card_ops_request on card_ops (request_id);
create unique index if not exists card_ops_ref on card_ops (ref) where ref is not null;
create unique index if not exists card_ops_one_refund on card_ops (request_id) where kind = 'refund' and status = 'open';
alter table card_ops enable row level security;
drop policy if exists card_ops_staff on card_ops;
create policy card_ops_staff on card_ops for select to authenticated using (is_staff());
revoke all on card_ops from public, anon, authenticated;
grant select on card_ops to authenticated;
grant all on card_ops to service_role;

-- while cards are on, the transfer details are not given out anywhere
create or replace function pay_dest(p_key text) returns text language sql stable security definer set search_path = public as $$
  select case when setting_bool('card_on', false) then '' else setting_text(p_key) end
$$;
revoke all on function pay_dest(text) from public, anon, authenticated;
do $$
declare f regprocedure; src text;
begin
  foreach f in array array['public_track_full(uuid)', 'notify_new_request()', 'notify_visit_event()']::regprocedure[] loop
    src := pg_get_functiondef(f);
    if position('''instapay'', nullif(setting_text(''pay_' in src) = 0 then raise exception '%: transfer anchor not found', f; end if;
    src := replace(src, '''instapay'', nullif(setting_text(''pay_', '''card'', setting_bool(''card_on'', false), ''instapay'', nullif(setting_text(''pay_');
    execute replace(src, 'setting_text(''pay_', 'pay_dest(''pay_');
  end loop;
end $$;
select pg_temp.patch('submit_payment(uuid,numeric,text,text,text,text)', 'return submit_payment_base(',
  $a$if setting_bool('card_on', false) then raise exception 'الدفع بقى بالفيزا من لينك المتابعة'; end if;
  return submit_payment_base($a$);

-- the family presses "pay": the server gets the order to send to the payment company
create or replace function start_card_payment(p_token uuid, p_amount numeric default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r requests; left_ numeric; due numeric; op uuid;
begin
  if not setting_bool('card_on', false) then raise exception 'الدفع بالفيزا لسه مش متاح'; end if;
  select * into r from requests where track_token = p_token for update;
  if r.id is null then raise exception 'الطلب مش موجود'; end if;
  if r.status = 'cancelled' then raise exception 'الطلب ده اتلغى'; end if;
  if r.price_confirmed_at is null then raise exception 'لسه بنراجع الحالة. السعر النهائي هيوصلك على واتساب، وبعدها تقدر تدفع'; end if;
  left_ := coalesce(r.total, 0) - r.paid_amount;
  if left_ <= 0 then raise exception 'الطلب ده متدفع بالكامل'; end if;
  due := coalesce(round(p_amount, 2), case when r.deposit_due > r.paid_amount and r.payment_status <> 'waived' then r.deposit_due - r.paid_amount else left_ end);
  if due <= 0 or due > left_ then raise exception 'المبلغ لازم يكون لحد % ج', left_; end if;
  insert into card_ops (request_id, kind, amount) values (r.id, 'charge', due) returning id into op;
  return jsonb_build_object('id', op, 'amount', due, 'code', r.code);
end $$;

-- the answer, after the server asked the payment company itself. Safe to repeat: the callback and the return page both call it
create or replace function finish_card_payment(p_op uuid, p_ok boolean, p_ref text, p_amount numeric default null, p_note text default null) returns text
language plpgsql security definer set search_path = public as $$
declare o card_ops; r requests;
begin
  select * into o from card_ops where id = p_op and kind = 'charge' for update;
  if o.id is null then raise exception 'card payment % not found', p_op; end if;
  if exists (select 1 from card_ops where ref = p_ref and request_id = o.request_id) then return 'done'; end if;
  if not p_ok then
    -- the family can try again on the same page, so a refusal does not close the order for good
    update card_ops set status = 'failed', note = left(p_note, 200), closed_at = now() where id = o.id and status <> 'done';
    return case when o.status = 'done' then 'done' else 'failed' end;
  end if;
  if p_ref is null or p_amount is distinct from o.amount then raise exception 'card payment %: amount % does not match %', p_op, p_amount, o.amount; end if;
  if o.status = 'done' then     -- charged twice for one order: record it, so management sees the extra and gives it back
    insert into card_ops (request_id, kind, amount, status, ref, note, closed_at) values (o.request_id, 'charge', p_amount, 'done', p_ref, 'دفعة مكررة', now());
  else
    update card_ops set status = 'done', ref = p_ref, note = null, closed_at = now() where id = o.id;
  end if;
  insert into payments (request_id, amount, method, status, source, reference, reviewed_at)
  values (o.request_id, p_amount, 'card', 'confirmed', 'customer', p_ref, now());
  perform refresh_request_payment(o.request_id);
  select * into r from requests where id = o.request_id;
  if r.status <> 'cancelled' then          -- after a cancellation the refund message covers it
    insert into visit_events (request_id, type, note) values (r.id, 'payment_confirmed', p_amount::text);
  end if;
  return 'done';
end $$;

-- management gives money back to the card it came from. Holds the amount until the payment company answers
create or replace function start_card_refund(p_request uuid, p_amount numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r requests; c card_ops; op uuid; most numeric;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  select * into r from requests where id = p_request for update;
  if r.id is null then raise exception 'الطلب مش موجود'; end if;
  p_amount := round(p_amount, 2);
  if p_amount is null or p_amount <= 0 then raise exception 'اكتب المبلغ'; end if;
  if p_amount > r.paid_amount then raise exception 'مش ممكن ترجّع أكتر من المدفوع (% ج)', r.paid_amount; end if;
  if exists (select 1 from card_ops where request_id = r.id and kind = 'refund' and status = 'open') then
    raise exception 'فيه استرداد لسه بيتراجع عند شركة الدفع. استنى نتيجته الأول';
  end if;
  select max(x.amount - x.back) into most from (
    select o.amount, coalesce((select sum(b.amount) from card_ops b where b.charge_id = o.id and b.status = 'done'), 0) as back
    from card_ops o where o.request_id = r.id and o.kind = 'charge' and o.status = 'done') x;
  if coalesce(most, 0) <= 0 then raise exception 'الطلب ده مفيهوش مبلغ مدفوع بالفيزا يرجع'; end if;
  if p_amount > most then raise exception 'أكبر مبلغ يرجع على الفيزا في المرة الواحدة % ج', most; end if;
  select o.* into c from card_ops o where o.request_id = r.id and o.kind = 'charge' and o.status = 'done'
    and o.amount - coalesce((select sum(b.amount) from card_ops b where b.charge_id = o.id and b.status = 'done'), 0) >= p_amount
    order by o.closed_at desc limit 1;
  insert into card_ops (request_id, kind, amount, charge_id, created_by) values (r.id, 'refund', p_amount, c.id, auth.uid()) returning id into op;
  return jsonb_build_object('id', op, 'amount', p_amount, 'code', r.code, 'charge_ref', c.ref);
end $$;

create or replace function finish_card_refund(p_op uuid, p_ok boolean, p_ref text default null, p_note text default null) returns text
language plpgsql security definer set search_path = public as $$
declare o card_ops;
begin
  select * into o from card_ops where id = p_op and kind = 'refund' for update;
  if o.id is null then raise exception 'card refund % not found', p_op; end if;
  if o.status <> 'open' then return o.status; end if;
  update card_ops set status = case when p_ok then 'done' else 'failed' end, ref = case when p_ok then p_ref end, note = left(p_note, 200), closed_at = now() where id = o.id;
  if not p_ok then return 'failed'; end if;
  insert into payments (request_id, amount, method, status, source, kind, reference, reviewed_by, reviewed_at)
  values (o.request_id, o.amount, 'card', 'confirmed', 'admin', 'refund', p_ref, o.created_by, now());
  perform refresh_request_payment(o.request_id);
  insert into visit_events (request_id, type, actor_id, note) values (o.request_id, 'refund_sent', o.created_by, o.amount::text);
  return 'done';
end $$;

revoke all on function start_card_payment(uuid, numeric), finish_card_payment(uuid, boolean, text, numeric, text),
  start_card_refund(uuid, numeric), finish_card_refund(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function start_card_payment(uuid, numeric), finish_card_payment(uuid, boolean, text, numeric, text),
  finish_card_refund(uuid, boolean, text, text) to service_role;
grant execute on function start_card_refund(uuid, numeric) to authenticated;

-- ---------- 4. The refund policy the family reads names the trip fee and how to pay ----------
select pg_temp.patch('public_contact()', $a$'review_url',$a$, $a$'trip_fee', setting_int('trip_fee', 100), 'card', setting_bool('card_on', false), 'review_url',$a$);
