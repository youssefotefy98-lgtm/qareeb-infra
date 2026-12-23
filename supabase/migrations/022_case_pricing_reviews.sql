-- Case-based pricing and public reviews.
--
-- 1. Prices are not public any more: visitors cannot read them from the site or its API.
--    The chat (server, service role) and management still can.
-- 2. A booking from the site, the chat or WhatsApp starts as an estimate. Management reviews the case and
--    sets the final price (up or down); only then is the customer asked to pay. Admin and phone bookings
--    are final from the start.
-- 3. Customers' ratings can be published on the site after management approves them.

alter type visit_event_type add value if not exists 'price_set';

insert into settings (key, value) values ('price_review_required', 'true')
on conflict (key) do nothing;

alter table requests
  add column if not exists price_confirmed_at timestamptz,
  add column if not exists price_note text,
  add column if not exists estimate_total numeric(10,2),
  add column if not exists estimate_nurse numeric(10,2);

-- every booking made before this change already had its price agreed
update requests set price_confirmed_at = coalesce(price_confirmed_at, created_at),
                    estimate_total = coalesce(estimate_total, total), estimate_nurse = coalesce(estimate_nurse, nurse_amount);

-- runs after the price, package and deposit triggers (they fire in name order)
create or replace function request_price_review() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.estimate_total := new.total;
  new.estimate_nurse := new.nurse_amount;
  if new.source in ('admin', 'phone') or not setting_bool('price_review_required', true) then
    new.price_confirmed_at := coalesce(new.price_confirmed_at, now());
  end if;
  return new;
end $$;
drop trigger if exists requests_zz_price_review on requests;
create trigger requests_zz_price_review before insert on requests for each row execute function request_price_review();

-- confirming the visit, or recording money against it, means the price was agreed
create or replace function request_price_agreed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.price_confirmed_at is null and (new.status = 'confirmed' or new.paid_amount > coalesce(old.paid_amount, 0)) then
    new.price_confirmed_at := now();
  end if;
  return new;
end $$;
drop trigger if exists requests_price_agreed on requests;
create trigger requests_price_agreed before update on requests for each row execute function request_price_agreed();

-- what the customer pays up front for a given price (same rule as the booking trigger)
create or replace function deposit_for(p_service smallint, p_total numeric, p_sessions smallint, p_every smallint, p_unit numeric)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare s services; d numeric;
begin
  select * into s from services where id = p_service;
  if not setting_bool('payment_required', true) then d := 0;
  elsif coalesce(p_sessions, 1) > 1 then d := coalesce(p_unit, 0) * least(p_sessions, ceil(7.0 / greatest(p_every, 1)));
  elsif s.deposit_amount is not null then d := s.deposit_amount;
  elsif s.kind = 'quick' then d := setting_int('deposit_default', 100);
  else d := coalesce(p_total, 0);
  end if;
  return least(coalesce(p_total, 0), round(d));
end $$;

-- management sets the final price after reviewing the case
create or replace function set_request_price(p_request uuid, p_total numeric, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r requests; rate numeric := 0; share numeric; nurse numeric; partner numeric; n smallint; unit numeric; dep numeric;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  select * into r from requests where id = p_request for update;
  if r.id is null then raise exception 'الطلب مش موجود'; end if;
  if r.status not in ('new', 'offered', 'nurse_accepted') then raise exception 'السعر مايتغيرش بعد ما الزيارة اتأكدت'; end if;
  p_total := round(coalesce(p_total, 0));
  if p_total <= 0 then raise exception 'اكتب السعر'; end if;
  if p_total < r.paid_amount then raise exception 'العميل دافع % ج، السعر مايبقاش أقل من كده', r.paid_amount; end if;
  if r.partner_id is not null then select commission_rate into rate from partners where id = r.partner_id; end if;
  -- the nurse's share follows a higher price; a lower price comes out of Qareeb's part, as with a manual discount
  share := case when coalesce(r.estimate_total, 0) > 0 then coalesce(r.estimate_nurse, r.nurse_amount) / r.estimate_total else 0 end;
  nurse := greatest(coalesce(r.estimate_nurse, r.nurse_amount, 0), round(p_total * share, 2));
  partner := round(p_total * coalesce(rate, 0), 2);
  if p_total - nurse - partner < 0 then
    raise exception 'السعر ده أقل من أجر الممرض (% ج)، مش هينفع', nurse + partner;
  end if;
  n := coalesce(r.sessions, 1);
  unit := round(p_total / n, 2);
  dep := deposit_for(r.service_id, p_total, n, r.every_days, unit);
  update requests set
    total = p_total, subtotal = p_total, nurse_amount = nurse, partner_amount = partner,
    company_amount = p_total - nurse - partner, unit_price = unit,
    single_price = case when n > 1 then single_price else p_total end,
    discount_amount = greatest(0, coalesce(list_price, 0) - p_total),
    discount_reason = case when package_id is not null then 'package' when coalesce(list_price, 0) > p_total then 'manual' end,
    deposit_due = dep, price_confirmed_at = now(), price_note = nullif(trim(p_note), '')
  where id = p_request returning * into r;
  perform refresh_request_payment(p_request);
  insert into visit_events (request_id, type, actor_id, note) values (p_request, 'price_set', auth.uid(), p_total::text);
  return jsonb_build_object('total', r.total, 'deposit', r.deposit_due, 'nurse', r.nurse_amount);
end $$;
revoke all on function set_request_price(uuid, numeric, text) from public, anon;
grant execute on function set_request_price(uuid, numeric, text) to authenticated;

-- no transfer is asked for before the final price
alter function submit_payment(uuid, numeric, text, text, text, text) rename to submit_payment_base;
revoke all on function submit_payment_base(uuid, numeric, text, text, text, text) from public, anon, authenticated;
create function submit_payment(p_token uuid, p_amount numeric, p_method text, p_reference text default null,
                               p_receipt text default null, p_source text default 'customer')
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from requests where track_token = p_token and price_confirmed_at is null and status <> 'cancelled') then
    raise exception 'لسه بنراجع الحالة. السعر النهائي هيوصلك على واتساب، وبعدها تقدر تحوّل';
  end if;
  return submit_payment_base(p_token, p_amount, p_method, p_reference, p_receipt, p_source);
end $$;
grant execute on function submit_payment(uuid, numeric, text, text, text, text) to anon, authenticated;

-- the tracking page says whether the price is final
alter function public_track(uuid) rename to public_track_full;
revoke all on function public_track_full(uuid) from public, anon, authenticated;
create function public_track(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t jsonb; r requests;
begin
  t := public_track_full(p_token);
  if t is null then return null; end if;
  select * into r from requests where track_token = p_token;
  return t || jsonb_build_object('price_confirmed', r.price_confirmed_at is not null, 'price_note', r.price_note,
                                 'estimate', r.estimate_total);
end $$;
grant execute on function public_track(uuid) to anon, authenticated;

-- prices are for management and the chat only
create or replace function can_see_prices() returns boolean
language sql stable security definer set search_path = public as $$
  select is_staff() or coalesce(auth.role(), '') = 'service_role'
$$;

alter function public_packages(smallint) rename to packages_priced;
revoke all on function packages_priced(smallint) from public, anon, authenticated;
create function public_packages(p_zone smallint default null)
returns table(id smallint, slug text, name_ar text, grp text, service_id smallint, service text, kind service_kind, hours numeric,
              sessions smallint, every_days smallint, discount numeric, single_price numeric, unit_price numeric, total numeric,
              list_total numeric, saving numeric, first_payment numeric, blurb text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not can_see_prices() then raise exception 'Only management'; end if;
  return query select * from packages_priced(p_zone);
end $$;
revoke all on function public_packages(smallint) from public, anon;
grant execute on function public_packages(smallint) to authenticated, service_role;

alter function public_quote(smallint, smallint, boolean) rename to quote_public_base;
revoke all on function quote_public_base(smallint, smallint, boolean) from public, anon, authenticated;
create function public_quote(p_service smallint, p_zone smallint, p_urgent boolean default false)
returns table(price numeric, hours numeric, service text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not can_see_prices() then raise exception 'Only management'; end if;
  return query select * from quote_public_base(p_service, p_zone, p_urgent);
end $$;
revoke all on function public_quote(smallint, smallint, boolean) from public, anon;
grant execute on function public_quote(smallint, smallint, boolean) to authenticated, service_role;

-- the booking trigger reads prices as the owner, so the raw price function can be closed too
alter function snapshot_request_price() security definer set search_path = public;
revoke all on function quote_price(smallint, smallint, uuid, boolean, date) from public, anon, authenticated;

-- what visitors may see about packages: everything except money
create or replace function public_package_list(p_zone smallint default null)
returns table(id smallint, slug text, name_ar text, grp text, service_id smallint, service text, kind service_kind,
              hours numeric, sessions smallint, every_days smallint, discount numeric, blurb text)
language sql stable security definer set search_path = public as $$
  select p.id, p.slug, p.name_ar, p.grp, s.id, s.name_ar, s.kind, s.hours, p.sessions, p.every_days, p.discount, p.blurb
  from packages p join services s on s.id = p.service_id and s.active
  where p.active order by p.sort, p.id
$$;
grant execute on function public_package_list(smallint) to anon, authenticated;

-- the new-request alert tells management when the price still needs review
do $$
declare src text;
begin
  src := pg_get_functiondef('notify_new_request()'::regprocedure);
  if position('''price'',        jsonb_build_object(' in src) = 0 then raise exception 'notify_new_request: price anchor not found'; end if;
  src := replace(src, '''price'',        jsonb_build_object(',
                      '''price_confirmed'', r.price_confirmed_at is not null, ''price'',        jsonb_build_object(');
  execute src;
end $$;

-- 3. reviews
alter table ratings
  add column if not exists published boolean not null default false,
  add column if not exists public_name text,
  add column if not exists published_at timestamptz,
  add column if not exists published_by uuid references profiles(id);

create or replace function publish_review(p_rating uuid, p_publish boolean, p_name text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Only management'; end if;
  update ratings set published = p_publish, public_name = coalesce(nullif(trim(p_name), ''), public_name),
                     published_at = case when p_publish then now() end, published_by = auth.uid()
  where id = p_rating;
  if not found then raise exception 'التقييم مش موجود'; end if;
end $$;
revoke all on function publish_review(uuid, boolean, text) from public, anon;
grant execute on function publish_review(uuid, boolean, text) to authenticated;

-- published reviews only: first name and area, never the phone or the patient
create or replace function public_reviews(p_limit int default 12)
returns table(stars smallint, comment text, name text, area text, service text, at date)
language sql stable security definer set search_path = public as $$
  select rt.stars, rt.comment,
         coalesce(rt.public_name, split_part(c.full_name, ' ', 1)),
         coalesce(nullif(p.district, ''), z.name_ar), s.name_ar, (rt.created_at at time zone 'Africa/Cairo')::date
  from ratings rt
  join visits v on v.id = rt.visit_id
  join requests r on r.id = v.request_id
  join customers c on c.id = r.customer_id
  join patients p on p.id = r.patient_id
  left join zones z on z.id = p.zone_id
  join services s on s.id = r.service_id
  where rt.published and coalesce(trim(rt.comment), '') <> ''
  order by rt.published_at desc nulls last
  limit least(greatest(p_limit, 1), 50)
$$;
grant execute on function public_reviews(int) to anon, authenticated;

create or replace function public_stats() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'visits',  (select count(*) from visits where status = 'completed'),
    'rating',  (select round(avg(stars)::numeric, 1) from ratings),
    'ratings', (select count(*) from ratings),
    'nurses',  (select count(*) from nurses where status = 'approved'))
$$;
grant execute on function public_stats() to anon, authenticated;
