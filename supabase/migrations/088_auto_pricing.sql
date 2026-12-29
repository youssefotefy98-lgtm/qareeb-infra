-- =========================================================
-- 088: the final price without management
--
-- 1. A quick visit is priced by its service, area, urgency and discount, so its price is final the moment it is booked.
-- 2. A 12 or 24-hour shift also depends on the patient: how they move, their weight, and dementia. The extras are percentages in
--    settings.case_pricing. The price is final once the family has answered and confirmed that the answers are right.
--    Home intensive care is the exception: its price already covers a patient in bed.
-- 3. After the first price, new answers that cost more change it until money is on its way. Answers that would cost less,
--    or that arrive after payment, never change it: management is told and decides.
-- 4. A price set by management is never touched by the system.
-- 5. settings.price_review_required = true brings back the old way: management prices every request.
-- Quick visits already waiting for a price stay with management; a waiting shift is priced when the family completes the answers.
-- =========================================================

create or replace function pg_temp.patch(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare src text := pg_get_functiondef(p_fn);
begin
  if position(p_from in src) = 0 then raise exception '%: anchor not found: %', p_fn, left(p_from, 60); end if;
  execute replace(src, p_from, p_to);
end $$;

alter type visit_event_type add value if not exists 'case_changed';

insert into settings (key, value) values
  ('price_review_required', 'false'),
  ('case_pricing', '{"help": 0, "wheelchair": 10, "bed": 15, "heavy": 10, "heavy_kg": 90, "dementia": 10}')
on conflict (key) do update set value = excluded.value;

alter table requests
  add column if not exists price_auto boolean not null default false,        -- the system set the price, not a person
  add column if not exists case_extras jsonb not null default '[]';          -- what the patient's answers added: [{"k": "bed", "p": 15}]
alter table request_case add column if not exists confirmed_at timestamptz;  -- the family said the answers are right

-- ---------- What the answers add ----------
create or replace function has_case_extras(p_service smallint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from services where id = p_service and kind in ('shift_12', 'shift_24') and category <> 'specialist')
$$;

-- an extra from the settings, as a whole percentage; anything unreadable counts as zero
create or replace function case_percent(p_key text) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select case when value ->> p_key ~ '^[0-9]{1,3}$' then least((value ->> p_key)::numeric, 100) end
                   from settings where key = 'case_pricing'), 0)
$$;

create or replace function case_extras_for(c request_case) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('k', x.k, 'p', case_percent(x.k)) order by x.n), '[]')
  from (values
    (1, c.mobility, c.mobility in ('help', 'wheelchair', 'bed')),
    -- weight matters when somebody has to move the patient
    (2, 'heavy', c.mobility in ('help', 'wheelchair', 'bed') and c.weight_kg >= coalesce((select case when value ->> 'heavy_kg' ~ '^[0-9]{1,3}$'
                   then (value ->> 'heavy_kg')::int end from settings where key = 'case_pricing'), 90)),
    (3, 'dementia', 'dementia' = any(c.conditions))) x(n, k, applies)
  where x.applies and case_percent(x.k) > 0
$$;

create or replace function extras_percent(p_extras jsonb) returns numeric language sql immutable set search_path = public as $$
  select coalesce(sum((x ->> 'p')::numeric), 0) from jsonb_array_elements(coalesce(p_extras, '[]')) x
$$;

-- The request with other extras: every part of the price moves together, so the nurse's share and a discount keep their proportion
create or replace function with_extras(r requests, p_extras jsonb) returns requests
language plpgsql stable security definer set search_path = public as $$
declare f numeric := (100 + extras_percent(p_extras)) / (100 + extras_percent(r.case_extras)); t numeric; before_tax numeric;
begin
  if f <> 1 and coalesce(r.total, 0) > 0 then
    t := ceil(round(r.total * f, 2));                                       -- whole pounds, never below the parts
    before_tax := round(coalesce(r.subtotal, r.total) * t / r.total, 2);
    r.nurse_amount := round(r.nurse_amount * f, 2);
    r.partner_amount := round(r.partner_amount * f, 2);
    r.company_amount := before_tax - coalesce(r.nurse_amount, 0) - coalesce(r.partner_amount, 0);
    r.list_price := round(r.list_price * f, 2);
    r.discount_amount := round(r.discount_amount * f, 2);
    r.single_price := round(r.single_price * f, 2);
    r.subtotal := before_tax; r.total := t;
    r.unit_price := round(t / greatest(coalesce(r.sessions, 1), 1), 2);
    r.deposit_due := deposit_for(r.service_id, r.total, r.sessions, r.every_days, r.unit_price);
  end if;
  r.case_extras := p_extras;
  return r;
end $$;

-- ---------- At booking ----------
-- still the last trigger before the row is written, after the price, package and deposit ones
create or replace function request_price_review() returns trigger
language plpgsql security definer set search_path = public as $$
declare c request_case; auto boolean := not setting_bool('price_review_required', true);
begin
  new.estimate_total := new.total;
  new.estimate_nurse := new.nurse_amount;
  if new.source in ('admin', 'phone') then
    -- a renewed package, or a patient we already know: the same extras as last time
    if auto and has_case_extras(new.service_id) then
      select x.* into c from request_case x join requests q on q.id = x.request_id where q.patient_id = new.patient_id order by q.created_at desc limit 1;
      if c.request_id is not null then new := with_extras(new, case_extras_for(c)); end if;
    end if;
    new.price_confirmed_at := coalesce(new.price_confirmed_at, now());
  elsif auto and not has_case_extras(new.service_id) then
    new.price_confirmed_at := coalesce(new.price_confirmed_at, now());
    new.price_auto := true;
  end if;
  return new;
end $$;

-- ---------- When the family saves the answers ----------
create or replace function auto_price(p_request uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r requests; c request_case; x jsonb; more numeric; n requests; paying boolean;
begin
  if setting_bool('price_review_required', true) then return; end if;
  select * into r from requests where id = p_request for update;
  if r.id is null or r.status in ('completed', 'cancelled') or not has_case_extras(r.service_id) then return; end if;
  if r.price_confirmed_at is not null and not r.price_auto then return; end if;          -- management's price
  select * into c from request_case where request_id = r.id;
  if c.confirmed_at is null or c.mobility is null or c.weight_kg is null then return; end if;

  x := case_extras_for(c);
  more := extras_percent(x) - extras_percent(r.case_extras);
  n := with_extras(r, x);
  if r.price_confirmed_at is not null then
    if more = 0 then return; end if;
    paying := r.status not in ('new', 'offered', 'nurse_accepted') or r.paid_amount > 0
              or exists (select 1 from payments where request_id = r.id and status = 'pending');
    if more < 0 or paying then
      -- the same news once: saving again without a change says nothing new
      if (select note from visit_events where request_id = r.id and type::text = 'case_changed' order by id desc limit 1) is distinct from n.total::text then
        insert into visit_events (request_id, type, note) values (r.id, 'case_changed', n.total::text);
      end if;
      return;
    end if;
  end if;
  update requests set total = n.total, subtotal = n.subtotal, nurse_amount = n.nurse_amount, partner_amount = n.partner_amount,
    company_amount = n.company_amount, list_price = n.list_price, discount_amount = n.discount_amount, single_price = n.single_price,
    unit_price = n.unit_price, deposit_due = n.deposit_due, case_extras = n.case_extras,
    price_auto = true, price_confirmed_at = now(), price_note = null
  where id = r.id;
  perform refresh_request_payment(r.id);
  insert into visit_events (request_id, type, note) values (r.id, 'price_set', n.total::text);
end $$;
revoke all on function has_case_extras(smallint), case_percent(text), case_extras_for(request_case), extras_percent(jsonb),
  with_extras(requests, jsonb), auto_price(uuid) from public, anon, authenticated;

select pg_temp.patch('public_case_save(uuid,jsonb)', $a$    updated_at = now()
  where request_id = r.id;$a$, $b$    confirmed_at = case when p_data ->> 'confirmed' = 'true' then now() else confirmed_at end,
    updated_at = now()
  where request_id = r.id;
  perform auto_price(r.id);$b$);
select pg_temp.patch('public_case(uuid)', $a$'open', r.status$a$,
  $b$'confirmed', c.confirmed_at is not null, 'prices', has_case_extras(r.service_id) and not setting_bool('price_review_required', true), 'open', r.status$b$);

-- ---------- Management's price wins ----------
select pg_temp.patch('set_request_price(uuid,numeric,text)', 'price_confirmed_at = now(),', $b$price_confirmed_at = now(), price_auto = false, case_extras = '[]',$b$);
-- a discount is taken from the price with its extras
select pg_temp.patch('apply_discount(uuid,numeric,text)', $a$  if r.partner_id is not null then select commission_rate$a$,
$b$  q.subtotal := round(q.subtotal * (100 + extras_percent(r.case_extras)) / 100, 2);
  q.nurse_amount := round(q.nurse_amount * (100 + extras_percent(r.case_extras)) / 100, 2);
  if r.partner_id is not null then select commission_rate$b$);
select pg_temp.patch('apply_discount(uuid,numeric,text)', 'total = sp.total', 'total = sp.total, price_auto = price_auto and r.price_confirmed_at is null');

-- ---------- What the family and the messages are told ----------
select pg_temp.patch('public_track(uuid)', $a$'price_note', r.price_note,$a$, $b$'price_note', r.price_note, 'price_auto', r.price_auto, 'case_extras', r.case_extras,
    'price_waits_case', r.price_confirmed_at is null and has_case_extras(r.service_id) and not setting_bool('price_review_required', true),$b$);
select pg_temp.patch('notify_new_request()', $a$'price_confirmed', r.price_confirmed_at is not null,$a$,
  $b$'price_confirmed', r.price_confirmed_at is not null, 'price_auto', not setting_bool('price_review_required', true),$b$);
select pg_temp.patch('notify_visit_event()', $a$'payment_status', r.payment_status,$a$, $b$'payment_status', r.payment_status, 'price_auto', r.price_auto,$b$);
