-- 017: payments through Qareeb
--   * every request has a deposit (عربون) that must arrive before management confirms the move;
--     the customer may pay the whole amount up front instead.
--   * the customer sends InstaPay / wallet / transfer and uploads the receipt from the tracking page
--     (or sends it on WhatsApp); management confirms or rejects each payment.
--   * after the visit the remaining balance is asked for on WhatsApp; if the customer pays the nurse
--     in cash, the nurse records it and it is deducted from her next payout.
--   * management can waive the deposit for a trusted customer (logged).

-- ---------- Settings ----------
insert into settings (key, value) values
  ('payment_required', 'true'::jsonb),        -- deposit needed before confirming the move
  ('deposit_default', '100'::jsonb),          -- EGP, quick visits; capped at the request total
  ('pay_instapay', '""'::jsonb),              -- InstaPay address, e.g. qareeb@instapay
  ('pay_wallet', '""'::jsonb),                -- wallet number (Vodafone Cash ...)
  ('pay_account_name', '""'::jsonb)           -- name the customer sees on the transfer
on conflict (key) do nothing;

create or replace function setting_bool(p_key text, p_default boolean) returns boolean
language sql stable as $$
  select coalesce((select (value #>> '{}')::boolean from settings where key = p_key), p_default)
$$;
create or replace function setting_text(p_key text) returns text
language sql stable as $$
  select coalesce((select value #>> '{}' from settings where key = p_key), '')
$$;

-- per service: null = deposit_default for quick visits, the whole amount for shifts and packages
alter table services add column if not exists deposit_amount numeric(10,2) check (deposit_amount is null or deposit_amount >= 0);

-- ---------- Request money state ----------
alter table requests add column if not exists deposit_due numeric(10,2) not null default 0;
alter table requests add column if not exists paid_amount numeric(10,2) not null default 0;
alter table requests add column if not exists payment_status text not null default 'unpaid';
alter table requests drop constraint if exists requests_payment_status_check;
alter table requests add constraint requests_payment_status_check
  check (payment_status in ('unpaid', 'deposit_paid', 'paid', 'waived'));
alter table requests add column if not exists deposit_waived_by uuid references profiles(id);
alter table requests add column if not exists deposit_waived_note text;

create or replace function set_request_deposit() returns trigger language plpgsql security definer set search_path = public as $$
declare s services; d numeric;
begin
  select * into s from services where id = new.service_id;
  if not setting_bool('payment_required', true) then
    d := 0;
  elsif s.deposit_amount is not null then
    d := s.deposit_amount;
  elsif s.kind = 'quick' then
    d := setting_int('deposit_default', 100);
  else
    d := coalesce(new.total, 0);                 -- shifts and packages are paid up front
  end if;
  new.deposit_due := least(coalesce(new.total, 0), d);
  return new;
end $$;
drop trigger if exists requests_set_deposit on requests;
-- runs after requests_price (alphabetical order of BEFORE triggers), so total is known
create trigger requests_set_deposit before insert or update of total, service_id on requests
  for each row execute function set_request_deposit();

-- ---------- Payments ----------
create table if not exists payments (
  id            uuid primary key default gen_random_uuid(),
  request_id    uuid not null references requests(id) on delete cascade,
  amount        numeric(10,2) not null check (amount > 0),
  method        text not null check (method in ('instapay', 'wallet', 'transfer', 'cash', 'card')),
  status        text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  source        text not null check (source in ('customer', 'whatsapp', 'nurse', 'admin')),
  reference     text,                               -- transfer reference or sender name/number
  receipt_path  text,                               -- storage: payment-receipts/<code>/<file>
  collected_by_nurse uuid references nurses(id),    -- cash the nurse holds: deducted from her payout
  note          text,                               -- rejection reason / admin note
  created_at    timestamptz not null default now(),
  reviewed_by   uuid references profiles(id),
  reviewed_at   timestamptz
);
create index if not exists payments_request on payments (request_id);
create index if not exists payments_pending on payments (created_at) where status = 'pending';
alter table payments enable row level security;
drop policy if exists payments_staff on payments;
create policy payments_staff on payments for all using (is_staff()) with check (is_staff());
drop policy if exists payments_nurse_read on payments;
create policy payments_nurse_read on payments for select
  using (collected_by_nurse = current_nurse_id());

drop trigger if exists payments_audit on payments;
create trigger payments_audit after insert or update or delete on payments for each row execute function audit_row();

-- receipts: private bucket, written only by the server (service role), read by management
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment-receipts', 'payment-receipts', false, 6291456, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'])
on conflict (id) do nothing;
drop policy if exists "receipts staff read" on storage.objects;
create policy "receipts staff read" on storage.objects for select
  using (bucket_id = 'payment-receipts' and public.is_staff());

-- new event types for the WhatsApp messages
alter type visit_event_type add value if not exists 'payment_submitted';
alter type visit_event_type add value if not exists 'payment_confirmed';
alter type visit_event_type add value if not exists 'payment_rejected';
alter type visit_event_type add value if not exists 'balance_due';
alter type visit_event_type add value if not exists 'cash_collected';

-- Recomputes paid amount and status from confirmed payments; keeps the invoice in step.
create or replace function refresh_request_payment(p_request uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r requests; paid numeric; st text;
begin
  select * into r from requests where id = p_request for update;
  select coalesce(sum(amount), 0) into paid from payments where request_id = p_request and status = 'confirmed';
  st := case when paid >= coalesce(r.total, 0) and coalesce(r.total, 0) > 0 then 'paid'
             when paid >= r.deposit_due and paid > 0 then 'deposit_paid'
             when r.payment_status = 'waived' then 'waived'
             else 'unpaid' end;
  update requests set paid_amount = paid, payment_status = st where id = p_request;
  update invoices set paid_amount = least(amount, paid),
    method = (select method from payments where request_id = p_request and status = 'confirmed' order by created_at desc limit 1),
    collected_by_nurse = exists (select 1 from payments where request_id = p_request and status = 'confirmed' and collected_by_nurse is not null),
    paid_at = case when paid >= amount then coalesce(paid_at, now()) else null end
  where request_id = p_request;
end $$;

-- the customer: from the tracking page (through the server) or the WhatsApp bot
create or replace function submit_payment(p_token uuid, p_amount numeric, p_method text,
  p_reference text default null, p_receipt text default null, p_source text default 'customer')
returns jsonb language plpgsql security definer set search_path = public as $$
declare r requests; pending int; pid uuid;
begin
  select * into r from requests where track_token = p_token;
  if r.id is null then raise exception 'الطلب مش موجود'; end if;
  if r.status = 'cancelled' then raise exception 'الطلب ده اتلغى'; end if;
  if p_method not in ('instapay', 'wallet', 'transfer') then raise exception 'اختار طريقة التحويل'; end if;
  if p_source not in ('customer', 'whatsapp') then raise exception 'مصدر مش معروف'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'اكتب المبلغ اللي حوّلته'; end if;
  if p_amount > coalesce(r.total, 0) - r.paid_amount + 1 then raise exception 'المبلغ أكبر من المطلوب (% ج)', coalesce(r.total, 0) - r.paid_amount; end if;
  if p_receipt is null and coalesce(trim(p_reference), '') = '' then raise exception 'ارفع صورة التحويل أو اكتب رقم العملية'; end if;
  select count(*) into pending from payments where request_id = r.id and status = 'pending';
  if pending >= 3 then raise exception 'عندك تحويلات لسه بنراجعها، هنأكدلك حالاً'; end if;
  insert into payments (request_id, amount, method, source, reference, receipt_path)
  values (r.id, round(p_amount, 2), p_method, p_source, nullif(trim(p_reference), ''), p_receipt)
  returning id into pid;
  insert into visit_events (request_id, type, note) values (r.id, 'payment_submitted', round(p_amount, 2)::text);
  return jsonb_build_object('id', pid, 'code', r.code);
end $$;

-- management: confirm or reject a submitted payment
drop function if exists review_payment(uuid, boolean, text);
create or replace function review_payment(p_payment uuid, p_ok boolean, p_note text default null, p_amount numeric default null)
returns void language plpgsql security definer set search_path = public as $$
declare pm payments; before_status text;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  select * into pm from payments where id = p_payment for update;
  if pm.id is null or pm.status <> 'pending' then raise exception 'التحويل ده اتراجع قبل كده'; end if;
  if not p_ok and coalesce(trim(p_note), '') = '' then raise exception 'اكتب سبب الرفض عشان يوصل للعميل'; end if;
  if p_ok and p_amount is not null then
    if p_amount <= 0 then raise exception 'المبلغ لازم يكون أكبر من صفر'; end if;
    update payments set amount = round(p_amount, 2) where id = p_payment;
    pm.amount := round(p_amount, 2);
  end if;
  select payment_status into before_status from requests where id = pm.request_id;
  update payments set status = case when p_ok then 'confirmed' else 'rejected' end,
    note = nullif(trim(p_note), ''), reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_payment;
  perform refresh_request_payment(pm.request_id);
  insert into visit_events (request_id, type, actor_id, note)
  values (pm.request_id, case when p_ok then 'payment_confirmed' else 'payment_rejected' end::visit_event_type, auth.uid(),
          case when p_ok then pm.amount::text else trim(p_note) end);
end $$;

-- management: money received directly (cash at the office, transfer seen in the account ...)
drop function if exists record_payment(uuid, numeric, text, boolean);
create or replace function record_payment(p_request uuid, p_amount numeric, p_method text, p_by_nurse boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare nid uuid;
begin
  if not is_staff() then raise exception 'Only management can record payments'; end if;
  if p_method not in ('cash', 'instapay', 'wallet', 'transfer', 'card') then raise exception 'طريقة دفع مش معروفة'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'اكتب المبلغ'; end if;
  if p_by_nurse then
    select nurse_id into nid from visits where request_id = p_request and status <> 'cancelled' order by starts_at desc limit 1;
    if nid is null then raise exception 'مفيش ممرض على الطلب ده'; end if;
  end if;
  insert into payments (request_id, amount, method, status, source, collected_by_nurse, reviewed_by, reviewed_at)
  values (p_request, round(p_amount, 2), p_method, 'confirmed', 'admin', nid, auth.uid(), now());
  perform refresh_request_payment(p_request);
end $$;

-- management: confirm without a deposit (trusted or repeat customer)
create or replace function waive_deposit(p_request uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Only management'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'اكتب السبب'; end if;
  update requests set payment_status = 'waived', deposit_waived_by = auth.uid(), deposit_waived_note = trim(p_note)
  where id = p_request and payment_status = 'unpaid';
end $$;

-- the nurse: cash the customer handed her
create or replace function nurse_record_cash(p_visit uuid, p_amount numeric)
returns void language plpgsql security definer set search_path = public as $$
declare v visits; r requests;
begin
  select * into v from visits where id = p_visit;
  if v.id is null or v.nurse_id is distinct from current_nurse_id() then raise exception 'Not your visit'; end if;
  if v.status not in ('arrived', 'started', 'handed_over', 'completed') then raise exception 'سجّل الكاش وانت عند المريض'; end if;
  select * into r from requests where id = v.request_id;
  if p_amount is null or p_amount <= 0 then raise exception 'اكتب المبلغ'; end if;
  if p_amount > coalesce(r.total, 0) - r.paid_amount + 1 then raise exception 'المتبقي على العميل % ج بس', coalesce(r.total, 0) - r.paid_amount; end if;
  insert into payments (request_id, amount, method, status, source, collected_by_nurse, reviewed_at)
  values (r.id, round(p_amount, 2), 'cash', 'confirmed', 'nurse', v.nurse_id, now());
  perform refresh_request_payment(r.id);
  insert into visit_events (visit_id, request_id, type, actor_id, note) values (v.id, r.id, 'cash_collected', auth.uid(), round(p_amount, 2)::text);
end $$;

-- ---------- No move before the deposit ----------
create or replace function confirm_move(p_offer uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare o offers; rq requests; s services; vid uuid;
begin
  if not is_staff() then raise exception 'Only management can confirm'; end if;
  select * into o from offers where id = p_offer;
  if o.status <> 'accepted' then raise exception 'Nurse has not accepted this request'; end if;
  select * into rq from requests where id = o.request_id;
  if setting_bool('payment_required', true) and rq.deposit_due > 0
     and rq.paid_amount < rq.deposit_due and rq.payment_status <> 'waived' then
    raise exception 'العربون (% ج) لسه ماوصلش. أكّد التحويل الأول أو اعفيه من العربون', rq.deposit_due;
  end if;
  select * into s from services where id = rq.service_id;
  update offers set status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = now() where id = p_offer;
  update requests set status = 'confirmed' where id = rq.id;
  insert into visits (request_id, nurse_id, starts_at, ends_at, status)
    values (rq.id, o.nurse_id, rq.scheduled_at, rq.scheduled_at + make_interval(mins => (s.hours * 60)::int), 'confirmed')
    returning id into vid;
  insert into visit_events (visit_id, request_id, type, actor_id, offer_id) values (vid, rq.id, 'admin_confirmed', auth.uid(), o.id);
  return vid;
end $$;

-- ---------- Invoice at completion carries what was already paid; ask for the rest ----------
create or replace function make_invoice() returns trigger language plpgsql security definer set search_path = public as $$
declare left_ numeric;
begin
  if new.status = 'completed' and old.status is distinct from 'completed' then
    insert into invoices (request_id, amount) values (new.id, coalesce(new.total, 0)) on conflict (request_id) do nothing;
    perform refresh_request_payment(new.id);
    left_ := coalesce(new.total, 0) - (select paid_amount from requests where id = new.id);
    if left_ > 0 then
      insert into visit_events (request_id, type, note) values (new.id, 'balance_due', left_::text);
    end if;
  end if;
  return new;
end $$;

-- ---------- Payouts: deduct cash each nurse holds ----------
create or replace function generate_payouts(p_day date default null)
returns int language plpgsql security definer set search_path = public as $$
declare b record; n int := 0; row record;
begin
  if not is_staff() and current_user not in ('postgres', 'supabase_admin') then raise exception 'Only management'; end if;
  select * into b from cycle_bounds(p_day);
  for row in
    select v.nurse_id,
           sum(r.nurse_amount) as gross,
           coalesce((select sum(pm.amount) from payments pm
                     where pm.collected_by_nurse = v.nurse_id and pm.status = 'confirmed'
                       and exists (select 1 from visits v2 where v2.request_id = pm.request_id and v2.nurse_id = v.nurse_id
                                     and v2.status = 'completed'
                                     and (v2.starts_at at time zone 'Africa/Cairo')::date between b.cycle_start and b.cycle_end)), 0) as cash_held
    from visits v
    join requests r on r.id = v.request_id
    where v.status = 'completed'
      and (v.starts_at at time zone 'Africa/Cairo')::date between b.cycle_start and b.cycle_end
    group by v.nurse_id
  loop
    insert into payouts (nurse_id, period_start, period_end, gross, deductions)
    values (row.nurse_id, b.cycle_start, b.cycle_end, row.gross, row.cash_held)
    on conflict (nurse_id, period_start) do update
      set gross = excluded.gross, deductions = excluded.deductions
      where payouts.status = 'open';
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------- Tracking page shows what to pay and how ----------
create or replace function public_track(p_token uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r requests; s services; z zones; v visits; n nurses; rt ratings; ev jsonb; pays jsonb;
begin
  select * into r from requests where track_token = p_token;
  if r.id is null then return null; end if;
  select * into s from services where id = r.service_id;
  select z2.* into z from zones z2 join patients p on p.zone_id = z2.id where p.id = r.patient_id;
  select * into v from visits where request_id = r.id and status <> 'cancelled' order by starts_at desc limit 1;
  if r.status in ('confirmed', 'in_progress', 'completed') then select * into n from nurses where id = v.nurse_id; end if;
  select * into rt from ratings where visit_id = v.id;
  select coalesce(jsonb_object_agg(type, to_char(at at time zone 'Africa/Cairo', 'HH24:MI')), '{}') into ev
    from (select distinct on (type) type::text as type, at from visit_events
          where request_id = r.id and type in ('admin_confirmed', 'on_the_way', 'arrived', 'started', 'completed')
          order by type, at desc) e;
  select coalesce(jsonb_agg(jsonb_build_object('amount', amount, 'method', method, 'status', status, 'note', note,
           'at', to_char(created_at at time zone 'Africa/Cairo', 'YYYY-MM-DD HH24:MI')) order by created_at), '[]')
    into pays from payments where request_id = r.id;
  return jsonb_build_object(
    'code', r.code, 'status', r.status, 'service', s.name_ar, 'hours', s.hours,
    'scheduled_at', r.scheduled_at, 'zone', z.name_ar, 'total', r.total,
    'list_price', r.list_price, 'discount', r.discount_amount,
    'nurse', case when n.id is null then null else jsonb_build_object(
               'name', split_part(n.full_name, ' ', 1), 'gender', n.gender, 'rating', n.rating_avg) end,
    'visit_status', v.status, 'steps', ev,
    'can_rate', r.status = 'completed' and rt.id is null, 'rated', rt.stars,
    'payment', jsonb_build_object(
      'required', setting_bool('payment_required', true),
      'deposit_due', r.deposit_due, 'paid', r.paid_amount, 'status', r.payment_status,
      'left', greatest(coalesce(r.total, 0) - r.paid_amount, 0),
      'deposit_left', greatest(r.deposit_due - r.paid_amount, 0),
      'items', pays,
      'instapay', nullif(setting_text('pay_instapay'), ''),
      'wallet', nullif(setting_text('pay_wallet'), ''),
      'account_name', nullif(setting_text('pay_account_name'), '')));
end $$;

-- the bot needs the token of the customer's latest request to attach a WhatsApp receipt
create or replace function latest_open_request(p_phone text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('token', r.track_token, 'code', r.code, 'total', r.total, 'paid', r.paid_amount,
                            'deposit_due', r.deposit_due, 'status', r.status)
  from requests r join customers c on c.id = r.customer_id
  where c.phone = regexp_replace(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), '^20', '0')
    and r.status <> 'cancelled' and (r.status <> 'completed' or r.paid_amount < coalesce(r.total, 0))
  order by r.created_at desc limit 1;
$$;

-- ---------- Event payload: customer name, payment state and link ----------
do $$
declare src text;
begin
  select pg_get_functiondef('public.notify_visit_event()'::regprocedure) into src;
  src := replace(src,
    '''zone'', z.name_ar, ''total'', r.total, ''nurse_amount'', r.nurse_amount),',
    '''zone'', z.name_ar, ''total'', r.total, ''nurse_amount'', r.nurse_amount,
                      ''track_token'', r.track_token, ''paid'', r.paid_amount, ''deposit_due'', r.deposit_due,
                      ''payment_status'', r.payment_status,
                      ''left'', greatest(coalesce(r.total, 0) - r.paid_amount, 0)),
    ''pay'',          jsonb_build_object(''instapay'', nullif(setting_text(''pay_instapay''), ''''),
                      ''wallet'', nullif(setting_text(''pay_wallet''), ''''),
                      ''account_name'', nullif(setting_text(''pay_account_name''), '''')),');
  if position('track_token' in src) = 0 then raise exception 'notify_visit_event: payload anchor not found'; end if;
  execute src;
end $$;


-- ---------- New-request alert: deposit, tracking link and where to pay ----------
do $$
declare src text;
begin
  select pg_get_functiondef('public.notify_new_request()'::regprocedure) into src;
  if position('track_token' in src) = 0 then
    src := replace(src, '''price'',        jsonb_build_object(''total'', r.total,',
      '''track_token'',  r.track_token,
    ''pay'',          jsonb_build_object(''required'', setting_bool(''payment_required'', true),
                                       ''instapay'', nullif(setting_text(''pay_instapay''), ''''),
                                       ''wallet'', nullif(setting_text(''pay_wallet''), ''''),
                                       ''account_name'', nullif(setting_text(''pay_account_name''), '''')),
    ''price'',        jsonb_build_object(''total'', r.total, ''deposit'', r.deposit_due,');
    if position('track_token' in src) = 0 then raise exception 'notify_new_request: payload anchor not found'; end if;
    execute src;
  end if;
end $$;

-- ---------- Dashboard: transfers waiting ----------
do $$
declare src text;
begin
  select pg_get_functiondef('public.admin_dashboard()'::regprocedure) into src;
  if position('payments_pending' in src) = 0 then
    src := replace(src, '''commissions_owed'',',
      '''payments_pending'', (select count(*) from payments where status = ''pending''),
    ''commissions_owed'',');
    execute src;
  end if;
end $$;

-- ---------- Existing requests ----------
update requests set total = total where status not in ('completed', 'cancelled');   -- fills deposit_due
update requests set payment_status = 'waived', deposit_waived_note = 'قبل نظام الدفع'
  where status in ('nurse_accepted', 'confirmed', 'in_progress', 'completed') and payment_status = 'unpaid';
insert into payments (request_id, amount, method, status, source, collected_by_nurse, reviewed_at)
  select i.request_id, i.paid_amount, coalesce(nullif(i.method, ''), 'cash'), 'confirmed', 'admin',
         case when i.collected_by_nurse then (select nurse_id from visits where request_id = i.request_id order by starts_at desc limit 1) end, coalesce(i.paid_at, now())
  from invoices i
  where i.paid_amount > 0 and not exists (select 1 from payments p where p.request_id = i.request_id)
    and coalesce(nullif(i.method, ''), 'cash') in ('instapay', 'wallet', 'transfer', 'cash', 'card');
select refresh_request_payment(id) from requests where id in (select request_id from payments);


-- ---------- Nurse app: what the customer still owes, and cash she already took ----------
drop function if exists my_visits(boolean);
create or replace function my_visits(p_include_recent boolean default false)
returns table (
  visit_id uuid, status visit_status, request_code int, service text, service_kind service_kind,
  starts_at timestamptz, ends_at timestamptz, patient_name text, age smallint, gender text,
  diagnosis text, allergies text, address text, lat double precision, lng double precision, zone text,
  amount numeric, note text, late_minutes int, customer_left numeric, cash_collected numeric)
language sql stable security definer set search_path = public as $$
  select v.id, v.status, r.code, s.name_ar, s.kind,
         v.starts_at, v.ends_at, p.full_name, p.age, p.gender,
         p.diagnosis, p.allergies, p.address, p.lat, p.lng, z.name_ar,
         r.nurse_amount, r.admin_note, v.late_minutes,
         greatest(coalesce(r.total, 0) - r.paid_amount, 0),
         coalesce((select sum(pm.amount) from payments pm where pm.request_id = r.id and pm.collected_by_nurse = v.nurse_id and pm.status = 'confirmed'), 0)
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
revoke all on function my_visits(boolean) from public, anon;
grant execute on function my_visits(boolean) to authenticated;

-- live updates in the admin list
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'payments') then
    execute 'alter publication supabase_realtime add table payments';
  end if;
end $$;

-- ---------- Grants ----------
revoke all on function submit_payment(uuid, numeric, text, text, text, text) from public, anon, authenticated;
grant execute on function submit_payment(uuid, numeric, text, text, text, text) to service_role;
revoke all on function latest_open_request(text) from public, anon, authenticated;
grant execute on function latest_open_request(text) to service_role;
revoke all on function refresh_request_payment(uuid) from public, anon, authenticated;
revoke all on function review_payment(uuid, boolean, text, numeric), record_payment(uuid, numeric, text, boolean),
  waive_deposit(uuid, text), nurse_record_cash(uuid, numeric) from public, anon;
grant execute on function review_payment(uuid, boolean, text, numeric), record_payment(uuid, numeric, text, boolean),
  waive_deposit(uuid, text), nurse_record_cash(uuid, numeric) to authenticated, service_role;
grant select, insert, update on payments to authenticated;
grant all on payments to service_role;
