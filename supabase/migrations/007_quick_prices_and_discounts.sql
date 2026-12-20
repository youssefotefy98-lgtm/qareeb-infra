-- =========================================================
-- 007: final launch prices for quick visits + discounts (owner decision, 20 Dec 2026)
--
-- Prices: Badr, Shorouk and Madinaty are far apart, so quick visits carry the
-- travel and coordination cost. Nurse keeps 75%.
--
-- Discounts are on top of the list price, never a separate price list:
--   promo   : a promo code at booking (percent or fixed EGP). Marketing cost,
--             so it comes out of the company's share; the nurse's pay is unchanged.
--   manual  : management lowers a request's price. Also from the company's share.
--   nearby  : the nurse who goes lives close to the patient, so travel is cheaper.
--             Shared: the nurse keeps 75% of the lower price.
-- A discount that would leave the company below zero is refused.
-- =========================================================

-- 1) New quick-visit prices (newest rule wins: valid_from, then id)
insert into price_rules (service_id, zone_id, base_price, hour_fee, discount, nurse_share, urgent_markup)
select s.id, null, p.price, 0, 0, 0.75, 0.30
from (values
  ('مساعد تمريض (كير للمريض)', 580::numeric),
  ('غيار جروح',                450),
  ('حقن ومحاليل',              500),
  ('تركيب كانيولا',            520),
  ('قسطرة',                    540)
) as p(name_ar, price)
join services s on s.name_ar = p.name_ar and s.active;

-- 2) Promo codes
create table if not exists promo_codes (
  code        text primary key check (code = upper(code)),
  kind        text not null check (kind in ('percent', 'amount')),
  value       numeric(10,2) not null check (value > 0),     -- 10 = 10% or 10 EGP
  max_discount numeric(10,2),                                 -- cap for percent codes
  service_ids smallint[],                                     -- null = all services
  zone_ids    smallint[],                                     -- null = all zones
  starts_on   date not null default current_date,
  ends_on     date,
  max_uses    int,
  used_count  int not null default 0,
  active      boolean not null default true,
  note        text,
  created_at  timestamptz not null default now()
);
alter table promo_codes enable row level security;
drop policy if exists staff_all on promo_codes;
create policy staff_all on promo_codes for all to authenticated using (is_staff()) with check (is_staff());
grant select, insert, update, delete on promo_codes to authenticated, service_role;
revoke all on promo_codes from anon;

-- 3) Discount fields on requests
alter table requests
  add column if not exists list_price      numeric(10,2),
  add column if not exists discount_amount numeric(10,2) not null default 0,
  add column if not exists discount_reason text check (discount_reason in ('promo', 'manual', 'nearby')),
  add column if not exists promo_code      text references promo_codes(code);

-- 4) One place that splits a price after a discount
create or replace function split_price(
  p_list numeric, p_list_nurse numeric, p_partner_rate numeric,
  p_discount numeric, p_reason text,
  out subtotal numeric, out nurse_amount numeric, out partner_amount numeric,
  out company_amount numeric, out total numeric)
language plpgsql stable as $$
declare
  share numeric := case when p_list > 0 then p_list_nurse / p_list else 0 end;
  tax   numeric := coalesce((select (value #>> '{}')::numeric from settings where key = 'tax_rate'), 0);
  d     numeric := greatest(0, least(coalesce(p_discount, 0), p_list));
begin
  subtotal := p_list - d;
  if p_reason = 'nearby' then
    nurse_amount := round(subtotal * share, 2);
  else
    nurse_amount := p_list_nurse;               -- promo / manual / none: nurse pay unchanged
  end if;
  partner_amount := round(subtotal * coalesce(p_partner_rate, 0), 2);
  company_amount := subtotal - nurse_amount - partner_amount;
  if company_amount < 0 then
    raise exception 'الخصم ده كبير: نصيب الشركة هيبقى بالسالب (%)', company_amount;
  end if;
  total := round(subtotal * (1 + tax), 2);
end $$;

-- 5) Booking: price the request, apply a promo code if one was given
create or replace function snapshot_request_price() returns trigger language plpgsql as $$
declare
  q record; z smallint; rate numeric := 0; pc promo_codes; d numeric := 0; sp record;
begin
  select zone_id into z from patients where id = new.patient_id;
  select * into q from quote_price(new.service_id, z, new.partner_id, new.urgent, (new.scheduled_at at time zone 'Africa/Cairo')::date);
  if new.partner_id is not null then select commission_rate into rate from partners where id = new.partner_id; end if;
  new.list_price := q.subtotal;

  if new.promo_code is not null then
    new.promo_code := upper(trim(new.promo_code));
    select * into pc from promo_codes
      where code = new.promo_code and active
        and starts_on <= current_date and (ends_on is null or ends_on >= current_date)
        and (max_uses is null or used_count < max_uses)
        and (service_ids is null or new.service_id = any(service_ids))
        and (z is null or zone_ids is null or z = any(zone_ids))
      for update;
    if pc.code is null then
      raise exception 'كود الخصم % مش صالح للطلب ده', new.promo_code;
    end if;
    d := case when pc.kind = 'percent' then round(q.subtotal * pc.value / 100, 2) else pc.value end;
    if pc.max_discount is not null then d := least(d, pc.max_discount); end if;
    update promo_codes set used_count = used_count + 1 where code = pc.code;
    new.discount_reason := 'promo';
  end if;

  select * into sp from split_price(q.subtotal, q.nurse_amount, rate, d, new.discount_reason);
  new.discount_amount := d;
  new.subtotal := sp.subtotal;  new.nurse_amount := sp.nurse_amount;  new.partner_amount := sp.partner_amount;
  new.company_amount := sp.company_amount;  new.total := sp.total;
  return new;
end $$;

-- 6) Management lowers a request's price before the visit is confirmed
create or replace function apply_discount(p_request uuid, p_amount numeric, p_reason text default 'manual')
returns requests language plpgsql security definer set search_path = public as $$
declare
  r requests; q record; z smallint; rate numeric := 0; sp record;
begin
  if not is_staff() then raise exception 'Only management can change prices'; end if;
  if p_reason not in ('manual', 'nearby') then raise exception 'Reason must be manual or nearby'; end if;
  select * into r from requests where id = p_request for update;
  if r.id is null then raise exception 'Request not found'; end if;
  if r.status not in ('new', 'offered', 'nurse_accepted') then
    raise exception 'السعر مايتغيرش بعد ما الإدارة أكدت الزيارة';
  end if;
  if r.promo_code is not null then
    raise exception 'الطلب ده عليه كود خصم بالفعل';
  end if;
  select zone_id into z from patients where id = r.patient_id;
  select * into q from quote_price(r.service_id, z, r.partner_id, r.urgent, (r.scheduled_at at time zone 'Africa/Cairo')::date);
  if r.partner_id is not null then select commission_rate into rate from partners where id = r.partner_id; end if;
  select * into sp from split_price(q.subtotal, q.nurse_amount, rate, p_amount, case when coalesce(p_amount, 0) > 0 then p_reason end);
  update requests set
    list_price = q.subtotal, discount_amount = greatest(0, least(coalesce(p_amount, 0), q.subtotal)),
    discount_reason = case when coalesce(p_amount, 0) > 0 then p_reason end,
    subtotal = sp.subtotal, nurse_amount = sp.nurse_amount, partner_amount = sp.partner_amount,
    company_amount = sp.company_amount, total = sp.total
  where id = p_request
  returning * into r;
  return r;
end $$;
revoke all on function apply_discount(uuid, numeric, text) from public, anon;
grant execute on function apply_discount(uuid, numeric, text) to authenticated, service_role;
revoke all on function split_price(numeric, numeric, numeric, numeric, text) from public, anon;

-- 7) The WhatsApp alert also carries the list price and any discount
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
                                       'partner', r.partner_amount, 'company', r.company_amount,
                                       'list', r.list_price, 'discount', r.discount_amount,
                                       'discount_reason', r.discount_reason, 'promo_code', r.promo_code),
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
