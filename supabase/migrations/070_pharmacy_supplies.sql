-- =========================================================
-- 070: medical supplies from a partner pharmacy near the patient (trial)
--
-- 1. The nurse picks what is running out from a fixed list, in the visit report. Supplies only: a medicine needs a
--    prescription and is between the family and the pharmacy, so it is not in the list and cannot be typed in.
-- 2. The database picks the nearest partner pharmacy that has everything, at the prices agreed with it.
-- 3. The family sees the items, the price and their discount on the tracking page. Nothing is ordered until they approve.
-- 4. The pharmacy gets a link: accept, on the way, delivered. It sees the address and phone only between accepting and
--    delivering, and never the patient's name or condition.
-- 5. The family pays the pharmacy. The rest of the agreed discount is what the pharmacy owes Qareeb. The nurse earns
--    nothing from an order, so there is no reason to ask for more than the patient needs.
--
-- settings.supplies_mode: off (nobody sees it), trial (only requests booked with a management phone number, and every
-- WhatsApp message goes to management), on.
-- =========================================================

insert into settings (key, value) values
  ('supplies_mode', '"off"'),
  ('supplies_radius_km', '6'),                 -- how far a pharmacy may be when it did not list the patient's district
  ('n8n_supply_url', to_jsonb('http://n8n-n8n-1:5678/webhook/qareeb-supplies'::text))
on conflict (key) do nothing;

-- ---------- Tables ----------
create table if not exists supply_items (
  id      smallserial primary key,
  name_ar text not null unique,
  unit    text not null,
  max_qty smallint not null default 10 check (max_qty between 1 and 100),
  active  boolean not null default true,
  sort    smallint not null default 100
);
insert into supply_items (name_ar, unit, max_qty, sort) values
  ('شاش معقم', 'كيس', 20, 10), ('قطن طبي', 'لفة', 5, 11), ('بلاستر طبي', 'بكرة', 5, 12), ('غيار لاصق معقم', 'قطعة', 20, 13),
  ('رباط ضاغط', 'لفة', 10, 14), ('جوانتي كشف', 'علبة', 3, 20), ('جوانتي معقم', 'جوز', 20, 21), ('كمامات', 'علبة', 3, 22),
  ('مسحات كحول', 'علبة', 3, 23), ('سرنجة 3 سم', 'قطعة', 30, 30), ('سرنجة 5 سم', 'قطعة', 30, 31), ('سرنجة 10 سم', 'قطعة', 30, 32),
  ('شرايط قياس السكر', 'علبة', 3, 40), ('شكاكات سكر', 'علبة', 3, 41), ('حفاضات كبار', 'كيس', 5, 50), ('مفرش سرير طبي', 'كيس', 5, 51)
on conflict (name_ar) do nothing;

alter table partners
  add column if not exists supplies_active   boolean not null default false,
  add column if not exists supply_discount   numeric(5,4) not null default 0,     -- what the pharmacy takes off its price
  add column if not exists customer_discount numeric(5,4) not null default 0,     -- the family's part of it
  add column if not exists delivery_fee      numeric(10,2) not null default 0,
  add column if not exists delivery_minutes  smallint not null default 60,
  add column if not exists districts         text[] not null default '{}';
alter table partners drop constraint if exists partners_supply_terms;
alter table partners add constraint partners_supply_terms check (
  supply_discount between 0 and 0.5 and customer_discount between 0 and supply_discount and delivery_fee >= 0 and delivery_minutes between 10 and 1440);

create table if not exists pharmacy_prices (
  pharmacy_id uuid not null references partners(id) on delete cascade,
  item_id     smallint not null references supply_items(id) on delete cascade,
  price       numeric(10,2) not null check (price > 0),
  available   boolean not null default true,
  updated_at  timestamptz not null default now(),
  primary key (pharmacy_id, item_id)
);

create table if not exists supply_orders (
  id             uuid primary key default gen_random_uuid(),
  code           serial unique,
  visit_id       uuid not null unique references visits(id) on delete cascade,    -- one order per visit
  request_id     uuid not null references requests(id) on delete cascade,
  nurse_id       uuid references nurses(id),
  pharmacy_id    uuid references partners(id),
  pharmacy_token uuid not null default gen_random_uuid(),                         -- a new one every time the pharmacy changes
  tried          uuid[] not null default '{}',                                    -- pharmacies that said no
  status         text not null default 'needs_pharmacy' check (status in
                   ('needs_pharmacy', 'waiting_family', 'sent', 'accepted', 'on_the_way', 'delivered', 'refused', 'expired', 'cancelled')),
  list_total     numeric(10,2),
  discount       numeric(10,2),       -- the family's
  delivery_fee   numeric(10,2),
  total          numeric(10,2),       -- what the family pays the pharmacy
  qareeb_amount  numeric(10,2),       -- what the pharmacy owes Qareeb once delivered
  offered_at     timestamptz, approved_at timestamptz, accepted_at timestamptz, on_way_at timestamptz, delivered_at timestamptz,
  closed_at      timestamptz,
  close_reason   text,
  family_reminded_at timestamptz, pharmacy_reminded_at timestamptz, silent_at timestamptz, late_at timestamptz,
  received_at    timestamptz,         -- the family confirmed
  problem        text, problem_at timestamptz, problem_closed_at timestamptz,
  settled_at     timestamptz,
  created_at     timestamptz not null default now()
);
create index if not exists supply_orders_request on supply_orders (request_id);
create index if not exists supply_orders_open on supply_orders (status) where status in ('needs_pharmacy', 'waiting_family', 'sent', 'accepted', 'on_the_way');
create unique index if not exists supply_orders_token on supply_orders (pharmacy_token);

create table if not exists supply_order_items (
  order_id uuid not null references supply_orders(id) on delete cascade,
  item_id  smallint not null references supply_items(id),
  name     text not null,             -- as it was when ordered
  unit     text not null,
  qty      smallint not null check (qty > 0),
  price    numeric(10,2),             -- the pharmacy's price for one, before the discount
  primary key (order_id, item_id)
);

create table if not exists supply_order_events (
  id       bigserial primary key,
  order_id uuid not null references supply_orders(id) on delete cascade,
  type     text not null,
  note     text,
  actor_id uuid references profiles(id) on delete set null default auth.uid(),
  at       timestamptz not null default now()
);
create index if not exists supply_order_events_order on supply_order_events (order_id, at);

do $$ declare t text; begin
  foreach t in array array['supply_items', 'pharmacy_prices', 'supply_orders', 'supply_order_items', 'supply_order_events'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists staff_all on %I', t);
    execute format('revoke all on %I from anon, authenticated', t);
    execute format('grant all on %I to service_role', t);
  end loop;
end $$;
-- management edits the list and the prices; orders move only through the functions below
create policy staff_all on supply_items for all to authenticated using (is_staff()) with check (is_staff());
create policy staff_all on pharmacy_prices for all to authenticated using (is_staff()) with check (is_staff());
create policy staff_all on supply_orders for select to authenticated using (is_staff());
create policy staff_all on supply_order_items for select to authenticated using (is_staff());
create policy staff_all on supply_order_events for select to authenticated using (is_staff());
grant select, insert, update on supply_items, pharmacy_prices to authenticated;
grant select on supply_orders, supply_order_items, supply_order_events to authenticated;
grant usage, select on sequence supply_items_id_seq to authenticated, service_role;

drop trigger if exists supply_orders_audit on supply_orders;
create trigger supply_orders_audit after insert or update or delete on supply_orders for each row execute function audit_row();
drop trigger if exists pharmacy_prices_audit on pharmacy_prices;
create trigger pharmacy_prices_audit after insert or update or delete on pharmacy_prices for each row execute function audit_row();

-- ---------- Who sees it ----------
create or replace function supplies_mode() returns text language sql stable security definer set search_path = public as $$
  select coalesce((select value #>> '{}' from settings where key = 'supplies_mode'), 'off')
$$;

create or replace function supplies_open_for(p_request uuid) returns boolean language sql stable security definer set search_path = public as $$
  select case supplies_mode() when 'on' then true when 'trial' then exists (
    select 1 from requests r join customers c on c.id = r.customer_id
      join profiles p on p.role in ('admin', 'ops') and length(regexp_replace(p.phone, '\D', '', 'g')) >= 10
        and right(regexp_replace(p.phone, '\D', '', 'g'), 10) = right(regexp_replace(c.phone, '\D', '', 'g'), 10)
    where r.id = p_request) else false end
$$;

create or replace function set_supplies_mode(p_mode text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'تشغيل سيستم المستلزمات للمدير بس'; end if;
  if p_mode is null or p_mode not in ('off', 'trial', 'on') then raise exception 'اختيار مش صحيح'; end if;
  update settings set value = to_jsonb(p_mode) where key = 'supplies_mode';
end $$;

-- ---------- Choosing the pharmacy ----------
-- those that can serve this order, best first: the patient's district is on its list, then the nearest
create or replace function supply_candidates(p_order uuid)
returns table (pharmacy_id uuid, name text, same_district boolean, distance_km numeric, missing int, list_total numeric)
language sql stable security definer set search_path = public as $$
  select x.* from (
    select ph.id, ph.name, exists (select 1 from unnest(ph.districts) d where lower(trim(d)) = lower(trim(p.district))) as same_district,
           km_between(ph.lat, ph.lng, p.lat, p.lng)::numeric as distance_km,
           (select count(*)::int from supply_order_items i left join pharmacy_prices pp on pp.pharmacy_id = ph.id and pp.item_id = i.item_id and pp.available
              where i.order_id = o.id and pp.price is null) as missing,
           (select sum(i.qty * pp.price) from supply_order_items i join pharmacy_prices pp on pp.pharmacy_id = ph.id and pp.item_id = i.item_id and pp.available
              where i.order_id = o.id) as list_total
    from supply_orders o join requests r on r.id = o.request_id join patients p on p.id = r.patient_id
      join partners ph on ph.kind = 'pharmacy' and ph.active and ph.supplies_active and ph.phone is not null
    where o.id = p_order
  ) x order by x.missing, x.same_district desc, x.distance_km nulls last, x.list_total
$$;

-- puts the order at one pharmacy at its prices and asks the family. False when it does not have everything.
create or replace function supply_offer(p_order uuid, p_pharmacy uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare ph partners; v_list numeric; v_disc numeric;
begin
  select * into ph from partners where id = p_pharmacy and kind = 'pharmacy' and active and supplies_active;
  if ph.id is null then return false; end if;
  if exists (select 1 from supply_order_items i left join pharmacy_prices pp on pp.pharmacy_id = ph.id and pp.item_id = i.item_id and pp.available
             where i.order_id = p_order and pp.price is null) then return false; end if;
  update supply_order_items i set price = pp.price from pharmacy_prices pp
    where i.order_id = p_order and pp.pharmacy_id = ph.id and pp.item_id = i.item_id;
  select sum(qty * price) into v_list from supply_order_items where order_id = p_order;
  if v_list is null then return false; end if;
  v_disc := floor(v_list * ph.customer_discount);                          -- whole pounds: it is paid in cash at the door
  update supply_orders set pharmacy_id = ph.id, pharmacy_token = gen_random_uuid(), status = 'waiting_family',
    list_total = v_list, discount = v_disc, delivery_fee = ph.delivery_fee, total = v_list - v_disc + ph.delivery_fee,
    qareeb_amount = floor(v_list * (ph.supply_discount - ph.customer_discount)), offered_at = now(), approved_at = null, accepted_at = null, on_way_at = null,
    family_reminded_at = null, pharmacy_reminded_at = null, silent_at = null, late_at = null
  where id = p_order;
  insert into supply_order_events (order_id, type, note) values (p_order, 'supplies_ready', ph.name);
  return true;
end $$;

-- the best pharmacy that has everything and has not refused; otherwise management chooses
create or replace function supply_find_pharmacy(p_order uuid, p_why text default null) returns void
language plpgsql security definer set search_path = public as $$
declare pick uuid;
begin
  -- the request was cancelled meanwhile: nobody is asked again
  if exists (select 1 from supply_orders o join requests r on r.id = o.request_id where o.id = p_order and r.status = 'cancelled') then
    update supply_orders set status = 'cancelled', closed_at = now(), close_reason = 'طلب الخدمة اتلغى' where id = p_order;
    insert into supply_order_events (order_id, type, note) values (p_order, 'supplies_cancelled', 'needs_pharmacy');
    return;
  end if;
  select c.pharmacy_id into pick from supply_candidates(p_order) c join supply_orders o on o.id = p_order
    where c.missing = 0 and not (c.pharmacy_id = any(o.tried))
      and (c.same_district or c.distance_km <= setting_int('supplies_radius_km', 6)) limit 1;
  if pick is not null and supply_offer(p_order, pick) then return; end if;
  update supply_orders set status = 'needs_pharmacy', pharmacy_id = null, pharmacy_token = gen_random_uuid(),
    list_total = null, discount = null, delivery_fee = null, total = null, qareeb_amount = null where id = p_order;
  insert into supply_order_events (order_id, type, note) values (p_order, 'supplies_no_pharmacy', p_why);
end $$;

-- ---------- The nurse ----------
create or replace function supply_list(p_visit uuid) returns table (id smallint, name_ar text, unit text, max_qty smallint)
language sql stable security definer set search_path = public as $$
  select i.id, i.name_ar, i.unit, i.max_qty from supply_items i
  where i.active and exists (select 1 from visits v where v.id = p_visit and v.nurse_id = current_nurse_id() and supplies_open_for(v.request_id))
  order by i.sort, i.id
$$;

-- p_items: [{"id": 1, "qty": 2}]. Sent again before the family approves, it replaces the first list.
create or replace function request_supplies(p_visit uuid, p_items jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v visits; o supply_orders; n int;
begin
  select * into v from visits where id = p_visit;
  if v.id is null or v.nurse_id is distinct from current_nurse_id() then raise exception 'الزيارة دي مش بتاعتك'; end if;
  if v.status not in ('arrived', 'started', 'handed_over') then raise exception 'المستلزمات بتتطلب وإنت عند المريض'; end if;
  if not supplies_open_for(v.request_id) then raise exception 'طلب المستلزمات مش شغال دلوقتي'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then raise exception 'اختار حاجة واحدة على الأقل'; end if;
  select count(distinct i.id) into n from jsonb_to_recordset(p_items) as x(id int, qty int) join supply_items i on i.id = x.id and i.active and x.qty between 1 and i.max_qty;
  if n <> jsonb_array_length(p_items) then raise exception 'فيه صنف أو كمية مش مقبولة، راجع المستلزمات'; end if;

  select * into o from supply_orders where visit_id = p_visit for update;
  if o.id is null then
    insert into supply_orders (visit_id, request_id, nurse_id) values (p_visit, v.request_id, v.nurse_id) returning * into o;
  elsif o.status not in ('needs_pharmacy', 'waiting_family') then
    return o.id;                                    -- already answered: saving the report again must not order twice
  elsif (select jsonb_object_agg(item_id, qty) from supply_order_items where order_id = o.id)
        = (select jsonb_object_agg(x.id, x.qty) from jsonb_to_recordset(p_items) as x(id int, qty int)) then
    return o.id;                                    -- same list: the family is not told twice
  end if;
  delete from supply_order_items where order_id = o.id;
  insert into supply_order_items (order_id, item_id, name, unit, qty)
    select o.id, i.id, i.name_ar, i.unit, sum(x.qty) from jsonb_to_recordset(p_items) as x(id int, qty int) join supply_items i on i.id = x.id
    group by i.id;
  perform supply_find_pharmacy(o.id);
  return o.id;
end $$;

-- ---------- The family (the tracking link) ----------
create or replace function public_supplies(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', o.id, 'code', o.code, 'status', o.status, 'pharmacy', ph.name, 'minutes', ph.delivery_minutes, 'nurse', split_part(n.full_name, ' ', 1),
    'items', (select jsonb_agg(jsonb_build_object('name', i.name, 'unit', i.unit, 'qty', i.qty, 'price', i.price) order by i.item_id) from supply_order_items i where i.order_id = o.id),
    'list_total', o.list_total, 'discount', o.discount, 'delivery_fee', o.delivery_fee, 'total', o.total,
    'qareeb_share', coalesce(o.qareeb_amount, 0) > 0,
    'approved_at', o.approved_at, 'on_way_at', o.on_way_at, 'delivered_at', o.delivered_at, 'received', o.received_at is not null, 'problem', o.problem
  ) order by o.created_at desc), '[]')
  from requests r join supply_orders o on o.request_id = r.id
    left join partners ph on ph.id = o.pharmacy_id left join nurses n on n.id = o.nurse_id
  where r.track_token = p_token
    and (o.status in ('waiting_family', 'sent', 'accepted', 'on_the_way')
         or (o.status = 'needs_pharmacy' and o.offered_at is not null)      -- the pharmacy apologised after the family approved
         or (o.status = 'delivered' and o.delivered_at > now() - interval '3 days'))
$$;

-- p_total is the price on the family's screen: if it changed meanwhile, they look again before approving
create or replace function public_supply_answer(p_token uuid, p_order uuid, p_approve boolean, p_total numeric default null) returns void
language plpgsql security definer set search_path = public as $$
declare o supply_orders;
begin
  select so.* into o from supply_orders so join requests r on r.id = so.request_id where so.id = p_order and r.track_token = p_token for update of so;
  if o.id is null then raise exception 'الطلب ده مش موجود'; end if;
  if o.status <> 'waiting_family' then raise exception 'الطلب ده اترد عليه خلاص'; end if;
  if p_approve is true then
    if exists (select 1 from requests where id = o.request_id and status = 'cancelled') then raise exception 'طلب الخدمة اتلغى، فمش هنقدر نطلب المستلزمات'; end if;
    if p_total is distinct from o.total then raise exception 'السعر اتغيّر، راجعه ووافق تاني'; end if;
    update supply_orders set status = 'sent', approved_at = now() where id = o.id;
    insert into supply_order_events (order_id, type) values (o.id, 'supplies_sent');
  else
    update supply_orders set status = 'refused', closed_at = now() where id = o.id;
    insert into supply_order_events (order_id, type) values (o.id, 'supplies_refused');
  end if;
end $$;

create or replace function public_supply_received(p_token uuid, p_order uuid, p_ok boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare o supply_orders;
begin
  select so.* into o from supply_orders so join requests r on r.id = so.request_id where so.id = p_order and r.track_token = p_token for update of so;
  if o.id is null or o.status <> 'delivered' then raise exception 'الطلب ده لسه ماوصلش'; end if;
  if p_ok is true then
    update supply_orders set received_at = coalesce(received_at, now()) where id = o.id;
  elsif o.problem_at is null then
    if coalesce(trim(p_note), '') = '' then raise exception 'اكتب المشكلة إيه'; end if;
    update supply_orders set problem = left(trim(p_note), 500), problem_at = now() where id = o.id;
    insert into supply_order_events (order_id, type, note) values (o.id, 'supplies_problem', left(trim(p_note), 500));
  end if;
end $$;

-- ---------- The pharmacy (its link for this order) ----------
create or replace function public_pharmacy_order(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'code', o.code, 'status', o.status, 'pharmacy', ph.name, 'district', coalesce(nullif(p.district, ''), z.name_ar), 'minutes', ph.delivery_minutes,
    'approved_at', o.approved_at, 'delivered_at', o.delivered_at,
    'items', (select jsonb_agg(jsonb_build_object('name', i.name, 'unit', i.unit, 'qty', i.qty, 'price', i.price) order by i.item_id) from supply_order_items i where i.order_id = o.id),
    'list_total', o.list_total, 'discount', o.discount, 'delivery_fee', o.delivery_fee, 'total', o.total, 'qareeb_amount', o.qareeb_amount,
    -- booked from abroad: the person in Egypt receives it
    'deliver_to', case when o.status in ('accepted', 'on_the_way') then jsonb_build_object(
       'name', coalesce(r.local_name, c.full_name), 'phone', coalesce(r.local_phone, c.phone), 'address', p.address,
       'maps_url', case when p.lat is not null then 'https://maps.google.com/?q=' || p.lat || ',' || p.lng end) end)
  from supply_orders o join partners ph on ph.id = o.pharmacy_id join requests r on r.id = o.request_id
    join customers c on c.id = r.customer_id join patients p on p.id = r.patient_id left join zones z on z.id = p.zone_id
  where o.pharmacy_token = p_token and o.approved_at is not null
    and (o.closed_at is null or o.closed_at > now() - interval '30 days')
$$;

create or replace function public_pharmacy_step(p_token uuid, p_step text, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare o supply_orders; v_why text;
begin
  select * into o from supply_orders where pharmacy_token = p_token and approved_at is not null for update;
  if o.id is null then raise exception 'اللينك ده مابقاش شغال'; end if;
  if p_step = 'accept' and o.status = 'sent' then
    update supply_orders set status = 'accepted', accepted_at = now() where id = o.id;
    insert into supply_order_events (order_id, type) values (o.id, 'supplies_accepted');
  elsif p_step = 'on_the_way' and o.status = 'accepted' then
    update supply_orders set status = 'on_the_way', on_way_at = now() where id = o.id;
    insert into supply_order_events (order_id, type) values (o.id, 'supplies_on_the_way');
  elsif p_step = 'delivered' and o.status in ('accepted', 'on_the_way') then
    update supply_orders set status = 'delivered', delivered_at = now(), closed_at = now() where id = o.id;
    insert into supply_order_events (order_id, type) values (o.id, 'supplies_delivered');
  elsif p_step = 'decline' and o.status in ('sent', 'accepted') then
    v_why := case p_reason when 'out_of_stock' then 'صنف مش موجود' when 'closed' then 'الصيدلية قافلة' when 'no_delivery' then 'مفيش حد يوصّل' else 'سبب تاني' end;
    insert into supply_order_events (order_id, type, note) values (o.id, 'supplies_declined', v_why);
    update supply_orders set tried = tried || o.pharmacy_id where id = o.id;
    -- another pharmacy has its own prices, so the family approves again
    perform supply_find_pharmacy(o.id, v_why);
  else
    raise exception 'الخطوة دي اتعملت خلاص، اعمل تحديث للصفحة';
  end if;
end $$;

-- ---------- Management ----------
create or replace function supply_set_pharmacy(p_order uuid, p_pharmacy uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o supply_orders;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  select * into o from supply_orders where id = p_order for update;
  if o.id is null or o.status not in ('needs_pharmacy', 'waiting_family', 'sent') then raise exception 'الطلب ده مابقاش ينفع يتنقل لصيدلية تانية'; end if;
  if exists (select 1 from requests where id = o.request_id and status = 'cancelled') then raise exception 'طلب الخدمة نفسه ملغي'; end if;
  if o.status = 'sent' then
    if o.pharmacy_id = p_pharmacy then raise exception 'الطلب عند الصيدلية دي فعلاً'; end if;
    insert into supply_order_events (order_id, type) values (o.id, 'supplies_moved');      -- while it is still theirs: they are told to stop
  end if;
  if not supply_offer(p_order, p_pharmacy) then raise exception 'الصيدلية دي مش عندها كل الأصناف بسعر. كمّل أسعارها الأول'; end if;
end $$;

create or replace function supply_cancel(p_order uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare o supply_orders;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  select * into o from supply_orders where id = p_order for update;
  if o.id is null or o.status not in ('needs_pharmacy', 'waiting_family', 'sent', 'accepted', 'on_the_way') then raise exception 'الطلب ده مقفول خلاص'; end if;
  update supply_orders set status = 'cancelled', closed_at = now(), close_reason = nullif(left(trim(p_reason), 200), '') where id = o.id;
  insert into supply_order_events (order_id, type, note) values (o.id, 'supplies_cancelled', o.status);   -- the messages depend on how far it had gone
end $$;

-- a cancelled request closes the supplies nobody approved yet; an approved order stays with management
create or replace function supply_request_cancelled() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  with u as (update supply_orders o set status = 'cancelled', closed_at = now(), close_reason = 'طلب الخدمة اتلغى'
      from supply_orders prev where prev.id = o.id and o.request_id = new.id and o.status in ('needs_pharmacy', 'waiting_family') returning o.id, prev.status as was)
    insert into supply_order_events (order_id, type, note) select id, 'supplies_cancelled', was from u;
  return new;
end $$;
drop trigger if exists requests_cancel_supplies on requests;
create trigger requests_cancel_supplies after update of status on requests for each row
  when (new.status = 'cancelled' and old.status is distinct from new.status) execute function supply_request_cancelled();

create or replace function supply_close_problem(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Only management'; end if;
  update supply_orders set problem_closed_at = now() where id = p_order and problem_at is not null and problem_closed_at is null;
end $$;

-- the pharmacy paid Qareeb its share for everything delivered so far
create or replace function settle_pharmacy(p_pharmacy uuid, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
declare v numeric;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  perform 1 from supply_orders where pharmacy_id = p_pharmacy and status = 'delivered' and settled_at is null for update;
  select coalesce(sum(qareeb_amount), 0) into v from supply_orders where pharmacy_id = p_pharmacy and status = 'delivered' and settled_at is null;
  if v = 0 then raise exception 'مفيش مستحقات على الصيدلية دي'; end if;
  if v is distinct from p_amount then raise exception 'المبلغ اتغيّر، اعمل تحديث وراجعه'; end if;   -- an order was delivered meanwhile
  update supply_orders set settled_at = now() where pharmacy_id = p_pharmacy and status = 'delivered' and settled_at is null;
end $$;

create or replace function admin_supplies() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Only management'; end if;
  return jsonb_build_object(
    'mode', supplies_mode(), 'is_owner', is_owner(),
    'items', (select jsonb_agg(to_jsonb(i) order by i.sort, i.id) from supply_items i),
    'pharmacies', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'phone', p.phone, 'active', p.active, 'supplies_active', p.supplies_active, 'districts', p.districts,
        'supply_discount', p.supply_discount, 'customer_discount', p.customer_discount, 'delivery_fee', p.delivery_fee, 'delivery_minutes', p.delivery_minutes,
        'lat', p.lat, 'lng', p.lng,
        'prices', coalesce((select jsonb_object_agg(pp.item_id, jsonb_build_object('price', pp.price, 'available', pp.available)) from pharmacy_prices pp where pp.pharmacy_id = p.id), '{}'),
        'delivered', (select count(*) from supply_orders o where o.pharmacy_id = p.id and o.status = 'delivered'),
        'declined', (select count(*) from supply_orders o where p.id = any(o.tried)),
        'accept_minutes', (select round(avg(extract(epoch from o.accepted_at - o.approved_at)) / 60) from supply_orders o where o.pharmacy_id = p.id and o.accepted_at is not null),
        'owed', (select coalesce(sum(o.qareeb_amount), 0) from supply_orders o where o.pharmacy_id = p.id and o.status = 'delivered' and o.settled_at is null)
      ) order by p.created_at) from partners p where p.kind = 'pharmacy'), '[]'),
    'orders', coalesce((select jsonb_agg(x.j order by x.open desc, x.created_at desc) from (
        select o.created_at, o.closed_at is null or (o.problem_at is not null and o.problem_closed_at is null) as open, to_jsonb(o) - 'pharmacy_token' || jsonb_build_object(
          'pharmacy', ph.name, 'pharmacy_phone', ph.phone, 'patient', p.full_name, 'district', p.district, 'customer', c.full_name, 'customer_phone', c.phone,
          'nurse', n.full_name, 'request_code', r.code, 'track_token', r.track_token,
          'items', (select jsonb_agg(jsonb_build_object('name', i.name, 'unit', i.unit, 'qty', i.qty, 'price', i.price) order by i.item_id) from supply_order_items i where i.order_id = o.id),
          'candidates', case when o.status in ('needs_pharmacy', 'waiting_family', 'sent') then (select jsonb_agg(to_jsonb(k)) from supply_candidates(o.id) k) end) as j
        from supply_orders o join requests r on r.id = o.request_id join patients p on p.id = r.patient_id join customers c on c.id = r.customer_id
          left join partners ph on ph.id = o.pharmacy_id left join nurses n on n.id = o.nurse_id
        order by open desc, o.created_at desc limit 100) x), '[]'));
end $$;

-- ---------- Timers ----------
create or replace function run_supply_timers() returns void
language plpgsql security definer set search_path = public as $$
begin
  -- the pharmacy did not answer: a reminder after 15 minutes, management after 30
  with u as (update supply_orders set pharmacy_reminded_at = now() where status = 'sent' and pharmacy_reminded_at is null and approved_at < now() - interval '15 minutes' returning id)
    insert into supply_order_events (order_id, type) select id, 'supplies_remind_pharmacy' from u;
  with u as (update supply_orders set silent_at = now() where status = 'sent' and silent_at is null and approved_at < now() - interval '30 minutes' returning id)
    insert into supply_order_events (order_id, type) select id, 'supplies_silent' from u;
  -- accepted but not there half an hour after the agreed time
  with u as (update supply_orders o set late_at = now() from partners ph where ph.id = o.pharmacy_id and o.status in ('accepted', 'on_the_way') and o.late_at is null
               and o.accepted_at < now() - make_interval(mins => ph.delivery_minutes + 30) returning o.id)
    insert into supply_order_events (order_id, type) select id, 'supplies_late' from u;
  -- the family: one reminder, in the daytime. No answer in two days closes it quietly
  if extract(hour from now() at time zone 'Africa/Cairo') between 9 and 21 then
    with u as (update supply_orders set family_reminded_at = now() where status = 'waiting_family' and family_reminded_at is null and offered_at < now() - interval '3 hours' returning id)
      insert into supply_order_events (order_id, type) select id, 'supplies_remind_family' from u;
  end if;
  with u as (update supply_orders set status = 'expired', closed_at = now() where status = 'waiting_family' and offered_at < now() - interval '48 hours' returning id)
    insert into supply_order_events (order_id, type) select id, 'supplies_expired' from u;
end $$;
select cron.schedule('qareeb-supplies', '*/5 * * * *', 'select public.run_supply_timers();');

-- ---------- n8n ----------
create or replace function notify_supply_event() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_url text := (select value #>> '{}' from settings where key = 'n8n_supply_url');
  v_secret text := (select value #>> '{}' from settings where key = 'n8n_webhook_secret');
  o supply_orders; r requests; c customers; ph partners; to_pharmacy boolean;
begin
  if coalesce(v_url, '') = '' or new.type in ('supplies_refused', 'supplies_expired') then return new; end if;
  select * into o from supply_orders where id = new.order_id;
  select * into r from requests where id = o.request_id;
  select * into c from customers where id = r.customer_id;
  select * into ph from partners where id = o.pharmacy_id;
  -- the pharmacy's link opens the address, so it is sent only where the message is for the pharmacy
  to_pharmacy := new.type in ('supplies_sent', 'supplies_remind_pharmacy', 'supplies_cancelled');
  perform net.http_post(url := v_url,
    body := jsonb_build_object('event', new.type, 'event_id', new.id, 'note', new.note,
      'trial', supplies_mode() <> 'on',              -- n8n then sends everything to management instead
      'order', jsonb_build_object('code', o.code, 'status', o.status, 'request_code', r.code, 'total', o.total, 'discount', o.discount, 'minutes', ph.delivery_minutes,
        'district', (select coalesce(nullif(p.district, ''), z.name_ar) from patients p left join zones z on z.id = p.zone_id where p.id = r.patient_id),
        'items', (select jsonb_agg(jsonb_build_object('name', i.name, 'unit', i.unit, 'qty', i.qty) order by i.item_id) from supply_order_items i where i.order_id = o.id)),
      'pharmacy', case when ph.id is not null then jsonb_build_object('name', ph.name, 'phone', ph.phone, 'token', case when to_pharmacy then o.pharmacy_token end) end,
      'customer', jsonb_build_object('name', c.full_name, 'phone', c.phone), 'track_token', r.track_token),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-qareeb-secret', coalesce(v_secret, '')),
    timeout_milliseconds := 5000);
  return new;
exception when others then
  raise warning 'notify_supply_event failed: %', sqlerrm;    -- never block the step itself
  return new;
end $$;
drop trigger if exists supply_order_events_notify on supply_order_events;
create trigger supply_order_events_notify after insert on supply_order_events for each row execute function notify_supply_event();

-- ---------- Management's to-do list, and deleting a request ----------
do $$
declare src text := pg_get_functiondef('public.admin_queue()'::regprocedure);
begin
  if position('supply_orders' in src) = 0 then
    src := replace(src, '    -- a nurse pressed the emergency button',
$x$    -- supplies: no pharmacy has them, the pharmacy is not answering or is late, or the family reported a problem
    select case when o.status = 'needs_pharmacy' then 'supply_pharmacy' when o.status = 'delivered' then 'supply_problem' when o.status = 'sent' then 'supply_silent' else 'supply_late' end,
           2, null, null, r.patient, concat_ws(' · ', ph.name, case when o.status = 'delivered' then left(o.problem, 160) end),
           case when o.status in ('needs_pharmacy', 'delivered') then r.customer_phone else ph.phone end,
           case o.status when 'needs_pharmacy' then o.created_at when 'delivered' then o.problem_at when 'sent' then o.approved_at else o.late_at end, o.id::text
    from supply_orders o join req r on r.id = o.request_id left join partners ph on ph.id = o.pharmacy_id
    where o.status = 'needs_pharmacy' or (o.status = 'sent' and o.silent_at is not null) or (o.status in ('accepted', 'on_the_way') and o.late_at is not null)
       or (o.status = 'delivered' and o.problem_at is not null and o.problem_closed_at is null)
    union all
    -- a nurse pressed the emergency button$x$);
    if position('supply_orders' in src) = 0 then raise exception 'admin_queue: anchor not found'; end if;
    execute src;
  end if;

  src := pg_get_functiondef('public.request_delete_check(uuid)'::regprocedure);
  if position('supply_orders' in src) = 0 then
    src := replace(src, '  return jsonb_build_object(''blocked'', v_block',
$x$  if v_block is null and exists (select 1 from supply_orders o where o.request_id = r.id and o.status in ('sent', 'accepted', 'on_the_way')) then
    v_block := 'فيه مستلزمات عند الصيدلية للطلب ده. الغيها الأول من صفحة المستلزمات، وبعدها تقدر تمسحه.';
  end if;
  return jsonb_build_object('blocked', v_block$x$);
    if position('supply_orders' in src) = 0 then raise exception 'request_delete_check: anchor not found'; end if;
    execute src;
  end if;
end $$;

-- ---------- Who may call what ----------
revoke all on function supplies_mode(), supplies_open_for(uuid), supply_candidates(uuid), supply_offer(uuid, uuid), supply_find_pharmacy(uuid, text),
  run_supply_timers(), notify_supply_event(), supply_request_cancelled() from public, anon, authenticated;
revoke all on function set_supplies_mode(text), supply_list(uuid), request_supplies(uuid, jsonb), supply_set_pharmacy(uuid, uuid), supply_cancel(uuid, text),
  supply_close_problem(uuid), settle_pharmacy(uuid, numeric), admin_supplies() from public, anon;
grant execute on function set_supplies_mode(text), supply_list(uuid), request_supplies(uuid, jsonb), supply_set_pharmacy(uuid, uuid), supply_cancel(uuid, text),
  supply_close_problem(uuid), settle_pharmacy(uuid, numeric), admin_supplies() to authenticated;
revoke all on function public_supplies(uuid), public_supply_answer(uuid, uuid, boolean, numeric), public_supply_received(uuid, uuid, boolean, text),
  public_pharmacy_order(uuid), public_pharmacy_step(uuid, text, text) from public;
grant execute on function public_supplies(uuid), public_supply_answer(uuid, uuid, boolean, numeric), public_supply_received(uuid, uuid, boolean, text),
  public_pharmacy_order(uuid), public_pharmacy_step(uuid, text, text) to anon, authenticated;
