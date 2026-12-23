-- 018: packages (several sessions or shifts at a discount), home ICU nursing, cancellation and refunds
--
-- Packages
--   * a package is N sessions of one service, one every `every_days` days, at a discount.
--   * a package request holds the whole price; confirming the move creates one visit per session,
--     each carrying its share of the nurse amount (payouts and the nurse app count per visit).
--   * the customer pays the first week up front (the whole package if it is a week or less);
--     before the paid days run out the customer is reminded on WhatsApp to pay the next week.
-- Cancellation and refunds (policy shown on /terms; follows Consumer Protection Law 181/2018:
--   refunds within 7 days by the same payment method; a service already delivered is not refundable)
--   * cancelled by Qareeb, no nurse found, nurse no-show: everything paid comes back.
--   * the customer cancels before the nurse sets off: everything paid comes back.
--   * the customer cancels after the nurse set off for a session: that session's call-out fee is kept
--     (the quick-visit deposit, never more than the session price); the rest comes back.
--   * delivered sessions are not refundable.
--   * packages: within 14 days of booking, unused sessions come back at the package rate;
--     after 14 days, delivered sessions are recounted at the single-session price and the rest comes back.

-- ---------- Home ICU nursing and clearer aide names ----------
update services set name_ar = 'مساعد تمريض شيفت 12 ساعة (رعاية مسنين)' where id = 6 and name_ar = 'رعاية مسنين 12 ساعة';
update services set name_ar = 'مساعد تمريض شيفت 24 ساعة (رعاية مسنين)' where id = 7 and name_ar = 'رعاية مسنين 24 ساعة';

insert into services (name_ar, kind, category, hours, report_form)
values ('تمريض رعاية مركزة في البيت 12 ساعة', 'shift_12', 'specialist', 12, 'general'),
       ('تمريض رعاية مركزة في البيت 24 ساعة', 'shift_24', 'specialist', 24, 'general')
on conflict (name_ar, category) do nothing;

insert into price_rules (service_id, zone_id, base_price, hour_fee, discount, nurse_share, urgent_markup)
select s.id, null, p.price, 0, 0, 0.80, 0
from services s join (values ('تمريض رعاية مركزة في البيت 12 ساعة', 1100), ('تمريض رعاية مركزة في البيت 24 ساعة', 1900)) p(name, price)
  on p.name = s.name_ar
where not exists (select 1 from price_rules r where r.service_id = s.id);

-- ---------- Packages ----------
create table if not exists packages (
  id          smallserial primary key,
  slug        text not null unique,
  service_id  smallint not null references services(id),
  name_ar     text not null,
  grp         text not null check (grp in ('aide', 'shifts', 'icu', 'courses')),
  sessions    smallint not null check (sessions between 2 and 60),
  every_days  smallint not null default 1 check (every_days between 1 and 7),
  discount    numeric(5,4) not null check (discount >= 0 and discount < 0.5),
  blurb       text,
  sort        smallint not null default 0,
  active      boolean not null default true
);
alter table packages enable row level security;
drop policy if exists packages_read on packages;
create policy packages_read on packages for select using (true);
drop policy if exists packages_staff on packages;
create policy packages_staff on packages for all using (is_staff()) with check (is_staff());
grant select on packages to anon, authenticated;
grant insert, update, delete on packages to authenticated;
drop trigger if exists packages_audit on packages;
create trigger packages_audit after insert or update or delete on packages for each row execute function audit_row();

insert into packages (slug, service_id, name_ar, grp, sessions, every_days, discount, blurb, sort)
select v.slug, s.id, v.name_ar, v.grp, v.sessions, v.every_days, v.discount, v.blurb, v.sort
from (values
  ('aide-visits-week',   'مساعد تمريض (كير للمريض)',                'باقة مساعد تمريض: زيارة يومية لمدة أسبوع', 'aide',    7, 1, 0.10, 'نظافة شخصية، تغيير وضعية، أكل وأدوية في مواعيدها، كل يوم لمدة أسبوع', 10),
  ('aide-visits-month',  'مساعد تمريض (كير للمريض)',                'باقة مساعد تمريض: زيارة يومية لمدة شهر',  'aide',   30, 1, 0.20, 'رعاية يومية ثابتة طول الشهر بأقل سعر للزيارة',                         11),
  ('aide-12-week',       'مساعد تمريض شيفت 12 ساعة (رعاية مسنين)',  'باقة مساعد تمريض 12 ساعة: أسبوع',          'aide',    7, 1, 0.10, 'مساعد تمريض جنب المريض 12 ساعة كل يوم لمدة أسبوع',                     12),
  ('aide-12-month',      'مساعد تمريض شيفت 12 ساعة (رعاية مسنين)',  'باقة مساعد تمريض 12 ساعة: شهر',            'aide',   30, 1, 0.18, '12 ساعة يومياً طول الشهر، مع تسليم مكتوب كل يوم',                     13),
  ('aide-24-week',       'مساعد تمريض شيفت 24 ساعة (رعاية مسنين)',  'باقة مساعد تمريض 24 ساعة: أسبوع',          'aide',    7, 1, 0.10, 'رعاية على مدار اليوم لمدة أسبوع',                                       14),
  ('aide-24-month',      'مساعد تمريض شيفت 24 ساعة (رعاية مسنين)',  'باقة مساعد تمريض 24 ساعة: شهر',            'aide',   30, 1, 0.18, 'رعاية على مدار اليوم طول الشهر',                                        15),
  ('home-shift-12-week', 'شيفت تمريض 12 ساعة',                      'باقة هوم شيفت تمريض 12 ساعة: أسبوع',       'shifts',  7, 1, 0.10, 'ممرض مرخّص 12 ساعة يومياً: علاج، قياسات، متابعة أجهزة',               20),
  ('home-shift-12-month','شيفت تمريض 12 ساعة',                      'باقة هوم شيفت تمريض 12 ساعة: شهر',         'shifts', 30, 1, 0.15, 'تمريض يومي طول الشهر لما بعد العمليات والحالات المزمنة',              21),
  ('home-shift-24-week', 'شيفت تمريض 24 ساعة',                      'باقة هوم شيفت تمريض 24 ساعة: أسبوع',       'shifts',  7, 1, 0.10, 'تمريض على مدار اليوم لمدة أسبوع',                                       22),
  ('home-shift-24-month','شيفت تمريض 24 ساعة',                      'باقة هوم شيفت تمريض 24 ساعة: شهر',         'shifts', 30, 1, 0.15, 'تمريض على مدار اليوم طول الشهر',                                        23),
  ('icu-12-week',        'تمريض رعاية مركزة في البيت 12 ساعة',      'باقة رعاية مركزة في البيت 12 ساعة: أسبوع', 'icu',     7, 1, 0.08, 'ممرض رعاية مركزة: أجهزة تنفس ومونيتور وشفط ورايل وجروح، 12 ساعة يومياً', 30),
  ('icu-12-month',       'تمريض رعاية مركزة في البيت 12 ساعة',      'باقة رعاية مركزة في البيت 12 ساعة: شهر',   'icu',    30, 1, 0.12, 'رعاية مركزة منزلية 12 ساعة يومياً طول الشهر',                         31),
  ('icu-24-week',        'تمريض رعاية مركزة في البيت 24 ساعة',      'باقة رعاية مركزة في البيت 24 ساعة: أسبوع', 'icu',     7, 1, 0.08, 'رعاية مركزة منزلية على مدار اليوم لمدة أسبوع',                         32),
  ('icu-24-month',       'تمريض رعاية مركزة في البيت 24 ساعة',      'باقة رعاية مركزة في البيت 24 ساعة: شهر',   'icu',    30, 1, 0.12, 'رعاية مركزة منزلية على مدار اليوم طول الشهر',                          33),
  ('injections-5',       'حقن ومحاليل',                             'كورس حقن أو محاليل: 5 جلسات',              'courses', 5, 1, 0.10, 'لكورسات المضاد الحيوي والمحاليل اليومية',                              40),
  ('injections-10',      'حقن ومحاليل',                             'كورس حقن أو محاليل: 10 جلسات',             'courses',10, 1, 0.15, 'كورس أطول بسعر أقل للجلسة',                                            41),
  ('wound-6',            'غيار جروح',                               'كورس غيار جروح: 6 جلسات يوم بعد يوم',      'courses', 6, 2, 0.10, 'غيار منتظم يوم بعد يوم مع متابعة التئام الجرح وصوره',                  42),
  ('wound-12',           'غيار جروح',                               'كورس غيار جروح: 12 جلسة يوم بعد يوم',      'courses',12, 2, 0.15, 'للجروح المزمنة وقرح الفراش وجروح السكر',                               43)
) v(slug, service, name_ar, grp, sessions, every_days, discount, blurb, sort)
join services s on s.name_ar = v.service
on conflict (slug) do nothing;

-- ---------- Request: sessions and package ----------
alter table requests drop constraint if exists requests_discount_reason_check;
alter table requests add constraint requests_discount_reason_check check (discount_reason in ('promo', 'manual', 'nearby', 'package'));
alter table payments add column if not exists kind text not null default 'payment';
alter table payments drop constraint if exists payments_kind_check;
alter table payments add constraint payments_kind_check check (kind in ('payment', 'refund'));

alter table requests add column if not exists package_id smallint references packages(id);
alter table requests add column if not exists sessions smallint not null default 1;
alter table requests add column if not exists every_days smallint not null default 1;
alter table requests add column if not exists unit_price numeric(10,2);          -- one session, after the package discount
alter table requests add column if not exists single_price numeric(10,2);        -- one session at the normal price (for refunds)
alter table visits add column if not exists nurse_amount numeric(10,2);
alter table visits add column if not exists session_no smallint;

-- Runs after requests_price (BEFORE triggers fire in name order) and before requests_set_deposit.
create or replace function apply_package() returns trigger language plpgsql security definer set search_path = public as $$
declare pk packages; n int; f numeric; t numeric;
begin
  new.single_price := new.total;
  if new.package_id is null then
    new.sessions := 1; new.unit_price := new.total;
    return new;
  end if;
  select * into pk from packages where id = new.package_id and active;
  if pk.id is null then raise exception 'الباقة دي مش متاحة'; end if;
  if pk.service_id <> new.service_id then raise exception 'الباقة مش للخدمة دي'; end if;
  if new.promo_code is not null then raise exception 'أكواد الخصم مش بتتطبق على الباقات، الباقة عليها خصم أصلاً'; end if;
  n := pk.sessions; f := n * (1 - pk.discount);
  new.sessions := n; new.every_days := pk.every_days;
  t := round(coalesce(new.total, 0) * f);
  new.list_price     := round(coalesce(new.list_price, new.total, 0) * n, 2);
  new.nurse_amount   := round(coalesce(new.nurse_amount, 0) * f, 2);
  new.partner_amount := round(coalesce(new.partner_amount, 0) * f, 2);
  -- subtotal = nurse + partner + Qareeb; tax (if any) sits between subtotal and total
  new.subtotal       := t - round((coalesce(new.total, 0) - coalesce(new.subtotal, new.total, 0)) * f, 2);
  new.company_amount := new.subtotal - new.nurse_amount - new.partner_amount;   -- rounding goes to Qareeb
  new.total          := t;
  new.discount_amount := greatest(0, new.list_price - t);
  new.discount_reason := 'package';
  new.unit_price := round(t / n, 2);
  return new;
end $$;
drop trigger if exists requests_qty on requests;
create trigger requests_qty before insert on requests for each row execute function apply_package();

-- deposit: a package pays its first week up front (all of it when it is a week or less)
create or replace function set_request_deposit() returns trigger language plpgsql security definer set search_path = public as $$
declare s services; d numeric;
begin
  select * into s from services where id = new.service_id;
  if not setting_bool('payment_required', true) then
    d := 0;
  elsif coalesce(new.sessions, 1) > 1 then
    d := coalesce(new.unit_price, 0) * least(new.sessions, ceil(7.0 / greatest(new.every_days, 1)));
  elsif s.deposit_amount is not null then
    d := s.deposit_amount;
  elsif s.kind = 'quick' then
    d := setting_int('deposit_default', 100);
  else
    d := coalesce(new.total, 0);
  end if;
  new.deposit_due := least(coalesce(new.total, 0), round(d));
  return new;
end $$;

-- ---------- Prices the customer sees ----------
create or replace function public_packages(p_zone smallint default null)
returns table (id smallint, slug text, name_ar text, grp text, service_id smallint, service text, kind service_kind, hours numeric,
               sessions smallint, every_days smallint, discount numeric, single_price numeric, unit_price numeric, total numeric,
               list_total numeric, saving numeric, first_payment numeric, blurb text)
language sql stable security definer set search_path = public as $$
  with z as (select coalesce(p_zone, (select id from zones where active order by id limit 1)) as zid)
  select p.id, p.slug, p.name_ar, p.grp, s.id, s.name_ar, s.kind, s.hours, p.sessions, p.every_days, p.discount,
         q.total, round(round(q.total * p.sessions * (1 - p.discount)) / p.sessions, 2),
         round(q.total * p.sessions * (1 - p.discount)), q.total * p.sessions,
         q.total * p.sessions - round(q.total * p.sessions * (1 - p.discount)),
         least(round(q.total * p.sessions * (1 - p.discount)),
               round(round(round(q.total * p.sessions * (1 - p.discount)) / p.sessions, 2) * least(p.sessions, ceil(7.0 / p.every_days)))),
         p.blurb
  from packages p
  join services s on s.id = p.service_id and s.active
  cross join z
  cross join lateral quote_price(s.id, z.zid, null, false) q
  where p.active
  order by p.sort, p.id
$$;
grant execute on function public_packages(smallint) to anon, authenticated, service_role;

-- ---------- Booking: optional package ----------
drop function if exists public_book(text, text, text, smallint, text, text, smallint, smallint, timestamptz, boolean, text, text, text, text, text, boolean, text, double precision, double precision, text);
create or replace function public_book(
  p_customer_name text, p_phone text,
  p_patient_name text, p_age smallint, p_gender text, p_address text, p_zone smallint,
  p_service smallint, p_scheduled_at timestamptz, p_urgent boolean default false,
  p_diagnosis text default null, p_allergies text default null, p_note text default null,
  p_promo text default null, p_partner_code text default null,
  p_accept_terms boolean default false,
  p_district text default null, p_lat double precision default null, p_lng double precision default null,
  p_source text default null, p_package smallint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  c customers; pid uuid; pt partners; r requests; open_count int; v_src request_source; pk packages;
begin
  if not coalesce(p_accept_terms, false) then raise exception 'لازم توافق على الشروط وسياسة الخصوصية'; end if;
  if v_phone like '20%' and length(v_phone) = 12 then v_phone := '0' || substr(v_phone, 3); end if;
  if v_phone !~ '^01[0125][0-9]{8}$' then raise exception 'رقم الموبايل مش صحيح'; end if;
  if coalesce(trim(p_customer_name), '') = '' or coalesce(trim(p_patient_name), '') = '' or coalesce(trim(p_address), '') = '' then
    raise exception 'الاسم والعنوان مطلوبين';
  end if;
  if p_package is not null then
    select * into pk from packages where id = p_package and active;
    if pk.id is null then raise exception 'الباقة دي مش متاحة'; end if;
    p_service := pk.service_id;
    if coalesce(trim(p_promo), '') <> '' then raise exception 'أكواد الخصم مش بتتطبق على الباقات، الباقة عليها خصم أصلاً'; end if;
    p_urgent := false;
  end if;
  if not exists (select 1 from services where id = p_service and active) then raise exception 'الخدمة مش متاحة'; end if;
  if not exists (select 1 from zones where id = p_zone and active) then raise exception 'المنطقة دي لسه مش متغطية'; end if;
  if p_scheduled_at < now() - interval '10 minutes' or p_scheduled_at > now() + interval '60 days' then
    raise exception 'اختار ميعاد من دلوقتي لحد شهرين قدام';
  end if;
  select count(*) into open_count from requests rq join customers cu on cu.id = rq.customer_id
    where cu.phone = v_phone and rq.status in ('new', 'offered') and rq.created_at > now() - interval '24 hours';
  if open_count >= 3 then raise exception 'عندك طلبات لسه بتتراجع، هنكلمك حالاً'; end if;

  if p_partner_code is not null and trim(p_partner_code) <> '' then
    select * into pt from partners where upper(code) = upper(trim(p_partner_code)) and active;
  end if;

  -- only the server-side bot may label its own bookings
  v_src := case when p_source in ('bot', 'whatsapp') and coalesce(auth.role(), '') = 'service_role' then p_source
                when pt.id is not null then 'partner' else 'website' end::request_source;
  if p_lat is not null and (p_lat not between 21 and 32 or p_lng not between 24 and 37) then p_lat := null; p_lng := null; end if;

  select * into c from customers where customers.phone = v_phone;
  if c.id is null then
    insert into customers (full_name, phone, source, partner_id)
    values (trim(p_customer_name), v_phone, v_src, pt.id)
    returning * into c;
  end if;

  select id into pid from patients
    where customer_id = c.id and lower(trim(full_name)) = lower(trim(p_patient_name)) order by created_at desc limit 1;
  if pid is null then
    insert into patients (customer_id, full_name, age, gender, diagnosis, allergies, address, zone_id, district, lat, lng)
    values (c.id, trim(p_patient_name), p_age, nullif(p_gender, ''), nullif(trim(p_diagnosis), ''), nullif(trim(p_allergies), ''), trim(p_address), p_zone,
            nullif(trim(p_district), ''), p_lat, p_lng)
    returning id into pid;
  else
    update patients set address = trim(p_address), zone_id = p_zone,
      district = coalesce(nullif(trim(p_district), ''), district),
      lat = coalesce(p_lat, case when trim(p_address) = address then lat end), lng = coalesce(p_lng, case when trim(p_address) = address then lng end),
      age = coalesce(p_age, age), diagnosis = coalesce(nullif(trim(p_diagnosis), ''), diagnosis),
      allergies = coalesce(nullif(trim(p_allergies), ''), allergies)
    where id = pid;
  end if;

  insert into requests (customer_id, patient_id, service_id, source, partner_id, scheduled_at, urgent, promo_code, customer_note, terms_accepted_at, package_id)
  values (c.id, pid, p_service, v_src, pt.id, p_scheduled_at,
          coalesce(p_urgent, false), nullif(trim(p_promo), ''), nullif(trim(p_note), ''), now(), pk.id)
  returning * into r;

  return jsonb_build_object('code', r.code, 'token', r.track_token, 'total', r.total, 'discount', r.discount_amount,
                            'sessions', r.sessions, 'deposit', r.deposit_due);
end $$;
revoke all on function public_book(text, text, text, smallint, text, text, smallint, smallint, timestamptz, boolean, text, text, text, text, text, boolean, text, double precision, double precision, text, smallint) from public;
grant execute on function public_book(text, text, text, smallint, text, text, smallint, smallint, timestamptz, boolean, text, text, text, text, text, boolean, text, double precision, double precision, text, smallint) to anon, authenticated, service_role;

-- ---------- One visit per session when the move is confirmed ----------
create or replace function confirm_move(p_offer uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare o offers; rq requests; s services; vid uuid; first_vid uuid; i int; n int; share numeric; st timestamptz;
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
  n := greatest(coalesce(rq.sessions, 1), 1);
  share := round(coalesce(rq.nurse_amount, 0) / n, 2);
  update offers set status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = now() where id = p_offer;
  update requests set status = 'confirmed' where id = rq.id;
  for i in 0 .. n - 1 loop
    st := rq.scheduled_at + make_interval(days => i * greatest(rq.every_days, 1));
    insert into visits (request_id, nurse_id, starts_at, ends_at, status, nurse_amount, session_no)
      values (rq.id, o.nurse_id, st, st + make_interval(mins => (s.hours * 60)::int), 'confirmed',
              case when i = n - 1 then coalesce(rq.nurse_amount, 0) - share * (n - 1) else share end, i + 1)
      returning id into vid;
    if i = 0 then first_vid := vid; end if;
  end loop;
  insert into visit_events (visit_id, request_id, type, actor_id, offer_id) values (first_vid, rq.id, 'admin_confirmed', auth.uid(), o.id);
  return first_vid;
end $$;

-- ---------- Nurse money per visit ----------
update visits v set nurse_amount = r.nurse_amount, session_no = 1
  from requests r where r.id = v.request_id and v.nurse_amount is null and coalesce(r.sessions, 1) = 1;

create or replace function generate_payouts(p_day date default null)
returns int language plpgsql security definer set search_path = public as $$
declare b record; n int := 0; row record;
begin
  if not is_staff() and current_user not in ('postgres', 'supabase_admin') then raise exception 'Only management'; end if;
  select * into b from cycle_bounds(p_day);
  for row in
    select v.nurse_id,
           sum(coalesce(v.nurse_amount, r.nurse_amount)) as gross,
           coalesce((select sum(case when pm.kind = 'refund' then -pm.amount else pm.amount end) from payments pm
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
    values (row.nurse_id, b.cycle_start, b.cycle_end, row.gross, greatest(row.cash_held, 0))
    on conflict (nurse_id, period_start) do update
      set gross = excluded.gross, deductions = excluded.deductions
      where payouts.status = 'open';
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function my_summary()
returns table (
  full_name text, gender text, points int, rating numeric,
  cycle_start date, cycle_end date, cycle_earnings numeric, cycle_visits int)
language plpgsql stable security definer set search_path = public as $$
declare
  n nurses;
  days int := setting_int('payout_cycle_days', 14);
  epoch date := date '2026-01-04';
  today date := (now() at time zone 'Africa/Cairo')::date;
  cs date;
begin
  select * into n from nurses where id = current_nurse_id();
  if n.id is null then return; end if;
  cs := epoch + ((today - epoch) / days) * days;
  return query
  select n.full_name, n.gender, n.points, n.rating_avg, cs, cs + days - 1,
         coalesce(sum(coalesce(v.nurse_amount, r.nurse_amount)), 0), count(*)::int
  from visits v join requests r on r.id = v.request_id
  where v.nurse_id = n.id and v.status = 'completed'
    and (v.starts_at at time zone 'Africa/Cairo')::date between cs and cs + days - 1;
end $$;

drop function if exists my_visits(boolean);
create or replace function my_visits(p_include_recent boolean default false)
returns table (
  visit_id uuid, status visit_status, request_code int, service text, service_kind service_kind,
  starts_at timestamptz, ends_at timestamptz, patient_name text, age smallint, gender text,
  diagnosis text, allergies text, address text, lat double precision, lng double precision, zone text,
  amount numeric, note text, late_minutes int, customer_left numeric, cash_collected numeric,
  session_no smallint, sessions smallint)
language sql stable security definer set search_path = public as $$
  select v.id, v.status, r.code, s.name_ar, s.kind,
         v.starts_at, v.ends_at, p.full_name, p.age, p.gender,
         p.diagnosis, p.allergies, p.address, p.lat, p.lng, z.name_ar,
         coalesce(v.nurse_amount, r.nurse_amount), r.admin_note, v.late_minutes,
         greatest(coalesce(r.total, 0) - r.paid_amount, 0),
         coalesce((select sum(pm.amount) from payments pm where pm.request_id = r.id and pm.collected_by_nurse = v.nurse_id and pm.status = 'confirmed' and pm.kind = 'payment'), 0),
         v.session_no, r.sessions
  from visits v
  join requests r on r.id = v.request_id
  join services s on s.id = r.service_id
  join patients p on p.id = r.patient_id
  left join zones z on z.id = p.zone_id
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

drop function if exists my_offers();
create or replace function my_offers()
returns table (offer_id uuid, status offer_status, request_code integer, service text, service_kind service_kind, hours numeric,
               scheduled_at timestamptz, zone text, amount numeric, note text, urgent boolean, sent_at timestamptz, expires_at timestamptz,
               sessions smallint, every_days smallint, package text)
language sql stable security definer set search_path = public as $$
  select o.id, o.status, r.code, s.name_ar, s.kind, s.hours,
         r.scheduled_at, z.name_ar, r.nurse_amount, r.admin_note, r.urgent,
         o.sent_at, o.expires_at, r.sessions, r.every_days, pk.name_ar
  from offers o
  join requests r on r.id = o.request_id
  join services s on s.id = r.service_id
  join patients p on p.id = r.patient_id
  left join zones z on z.id = p.zone_id
  left join packages pk on pk.id = r.package_id
  where o.nurse_id = current_nurse_id()
    and o.status in ('sent', 'accepted')
    and r.status in ('offered', 'nurse_accepted')
  order by r.scheduled_at
$$;
revoke all on function my_offers() from public, anon;
grant execute on function my_offers() to authenticated;

-- ---------- Refunds ----------
alter table requests add column if not exists cancelled_by text check (cancelled_by in ('customer', 'qareeb'));
alter table requests add column if not exists cancel_reason text;
alter table requests add column if not exists cancelled_at timestamptz;
alter table requests add column if not exists refund_due numeric(10,2) not null default 0;
alter table requests add column if not exists refunded_amount numeric(10,2) not null default 0;

alter type visit_event_type add value if not exists 'refund_due';
alter type visit_event_type add value if not exists 'refund_sent';
alter type visit_event_type add value if not exists 'package_topup';

-- paid = payments in − refunds out
create or replace function refresh_request_payment(p_request uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r requests; paid numeric; refunded numeric; st text;
begin
  select * into r from requests where id = p_request for update;
  select coalesce(sum(amount) filter (where kind = 'payment'), 0), coalesce(sum(amount) filter (where kind = 'refund'), 0)
    into paid, refunded from payments where request_id = p_request and status = 'confirmed';
  paid := paid - refunded;
  st := case when paid >= coalesce(r.total, 0) and coalesce(r.total, 0) > 0 then 'paid'
             when paid >= r.deposit_due and paid > 0 then 'deposit_paid'
             when r.payment_status = 'waived' then 'waived'
             else 'unpaid' end;
  update requests set paid_amount = paid, payment_status = st, refunded_amount = refunded where id = p_request;
  update invoices set paid_amount = least(amount, greatest(paid, 0)),
    method = (select method from payments where request_id = p_request and status = 'confirmed' and kind = 'payment' order by created_at desc limit 1),
    collected_by_nurse = exists (select 1 from payments where request_id = p_request and status = 'confirmed' and collected_by_nurse is not null),
    paid_at = case when paid >= amount then coalesce(paid_at, now()) else null end
  where request_id = p_request;
end $$;

-- What the policy gives back if the request were cancelled now (by whom it is cancelled).
create or replace function refund_quote(p_request uuid, p_by text default 'customer')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r requests; s services; done int; moving int; used numeric := 0; fee numeric := 0; refund numeric; rule text;
  within14 boolean; session_fee numeric;
begin
  select * into r from requests where id = p_request;
  if r.id is null then return null; end if;
  select * into s from services where id = r.service_id;
  select count(*) filter (where status in ('completed', 'handed_over', 'started')),
         count(*) filter (where status in ('on_the_way', 'arrived'))
    into done, moving from visits where request_id = r.id;
  within14 := now() < r.created_at + interval '14 days';
  session_fee := least(coalesce(r.unit_price, r.total, 0), greatest(setting_int('deposit_default', 100), 0));

  if p_by = 'qareeb' then
    used := coalesce(r.unit_price, r.total, 0) * done;
    rule := case when done = 0 then 'الإلغاء من قريب: كل المدفوع بيرجع' else 'الإلغاء من قريب: الجلسات اللي اتنفذت بس بتتحسب' end;
  elsif done = 0 and moving = 0 then
    rule := 'إلغاء قبل ما الممرض يتحرك: كل المدفوع بيرجع';
  else
    if coalesce(r.sessions, 1) = 1 then
      used := case when done > 0 then coalesce(r.total, 0) else 0 end;
      rule := case when done > 0 then 'الخدمة اتنفذت: مفيش استرداد' else 'الممرض كان اتحرك: رسوم المشوار بس بتتخصم' end;
    elsif within14 then
      used := coalesce(r.unit_price, 0) * done;
      rule := 'إلغاء باقة خلال 14 يوم: الجلسات اللي اتنفذت بسعر الباقة والباقي بيرجع';
    else
      used := coalesce(r.single_price, r.unit_price, 0) * done;
      rule := 'إلغاء باقة بعد 14 يوم: الجلسات اللي اتنفذت بالسعر العادي والباقي بيرجع';
    end if;
    if moving > 0 then fee := session_fee * moving; end if;
  end if;
  used := least(coalesce(r.total, 0), used);
  refund := greatest(0, round(r.paid_amount - used - fee));
  return jsonb_build_object('paid', r.paid_amount, 'used', used, 'fee', fee, 'refund', refund, 'rule', rule,
                            'done_sessions', done, 'moving', moving, 'owes', greatest(0, round(used + fee - r.paid_amount)));
end $$;

-- management cancels (on the customer's behalf or Qareeb's own decision)
create or replace function cancel_request(p_request uuid, p_by text, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r requests; q jsonb;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  if p_by not in ('customer', 'qareeb') then raise exception 'مين اللي لغى؟'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'اكتب سبب الإلغاء'; end if;
  select * into r from requests where id = p_request for update;
  if r.status in ('cancelled') then raise exception 'الطلب ملغي أصلاً'; end if;
  if r.status = 'completed' then raise exception 'الطلب خلص، لو في مشكلة اعمل استرداد من قسم الدفع'; end if;
  q := refund_quote(p_request, p_by);
  update requests set cancelled_by = p_by, cancel_reason = trim(p_reason), cancelled_at = now(),
                      refund_due = (q ->> 'refund')::numeric, status = 'cancelled'
  where id = p_request;
  if (q ->> 'refund')::numeric > 0 then
    insert into visit_events (request_id, type, actor_id, note) values (p_request, 'refund_due', auth.uid(), q ->> 'refund');
  end if;
  return q;
end $$;

-- the customer cancels from the tracking page, only before the nurse sets off
create or replace function public_cancel(p_token uuid, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r requests; q jsonb;
begin
  select * into r from requests where track_token = p_token for update;
  if r.id is null then raise exception 'الطلب مش موجود'; end if;
  if r.status in ('cancelled', 'completed') then raise exception 'الطلب ده مش ممكن يتلغي دلوقتي'; end if;
  if exists (select 1 from visits where request_id = r.id and status in ('on_the_way', 'arrived', 'started', 'handed_over', 'completed')) then
    raise exception 'الممرض اتحرك أو الخدمة بدأت، كلمنا على واتساب وإحنا نظبطها معاك';
  end if;
  q := refund_quote(r.id, 'customer');
  update requests set cancelled_by = 'customer', cancel_reason = coalesce(nullif(trim(p_reason), ''), 'العميل لغى من لينك المتابعة'),
                      cancelled_at = now(), refund_due = (q ->> 'refund')::numeric, status = 'cancelled'
  where id = r.id;
  if (q ->> 'refund')::numeric > 0 then
    insert into visit_events (request_id, type, note) values (r.id, 'refund_due', q ->> 'refund');
  end if;
  return q;
end $$;

-- management records money sent back (also for a complaint on a completed request)
create or replace function record_refund(p_request uuid, p_amount numeric, p_method text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r requests;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  if p_method not in ('instapay', 'wallet', 'transfer', 'cash', 'card') then raise exception 'طريقة مش معروفة'; end if;
  select * into r from requests where id = p_request for update;
  if p_amount is null or p_amount <= 0 then raise exception 'اكتب المبلغ'; end if;
  if p_amount > r.paid_amount then raise exception 'مش ممكن ترجّع أكتر من المدفوع (% ج)', r.paid_amount; end if;
  insert into payments (request_id, amount, method, status, source, kind, note, reviewed_by, reviewed_at)
  values (p_request, round(p_amount, 2), p_method, 'confirmed', 'admin', 'refund', nullif(trim(p_note), ''), auth.uid(), now());
  perform refresh_request_payment(p_request);
  insert into visit_events (request_id, type, actor_id, note) values (p_request, 'refund_sent', auth.uid(), round(p_amount, 2)::text);
end $$;

-- ---------- Packages: ask for the next week before the paid days run out ----------
create or replace function package_topup() returns trigger language plpgsql security definer set search_path = public as $$
declare r requests; done int; covered int; nxt numeric;
begin
  if new.status <> 'completed' or old.status = 'completed' then return new; end if;
  select * into r from requests where id = new.request_id;
  if coalesce(r.sessions, 1) <= 1 or r.status = 'cancelled' then return new; end if;
  if r.paid_amount >= coalesce(r.total, 0) then return new; end if;
  select count(*) into done from visits where request_id = r.id and status = 'completed';
  covered := floor(r.paid_amount / nullif(r.unit_price, 0));
  if covered - done > 2 then return new; end if;                -- still more than two paid sessions ahead
  if exists (select 1 from visit_events where request_id = r.id and type = 'package_topup' and at > now() - interval '3 days') then return new; end if;
  nxt := least(coalesce(r.total, 0) - r.paid_amount, r.unit_price * ceil(7.0 / greatest(r.every_days, 1)));
  insert into visit_events (request_id, type, note) values (r.id, 'package_topup', round(nxt)::text);
  return new;
end $$;
drop trigger if exists visits_package_topup on visits;
create trigger visits_package_topup after update of status on visits for each row execute function package_topup();

-- ---------- Tracking page: package, sessions done, cancel and refund ----------
do $$
declare src text;
begin
  select pg_get_functiondef('public.public_track(uuid)'::regprocedure) into src;
  if position('refund_due' in src) = 0 then
    src := replace(src, '''payment'', jsonb_build_object(',
      '''package'', (select name_ar from packages where id = r.package_id),
    ''sessions'', r.sessions, ''every_days'', r.every_days, ''unit_price'', r.unit_price,
    ''sessions_done'', (select count(*) from visits where request_id = r.id and status = ''completed''),
    ''next_session'', (select min(starts_at) from visits where request_id = r.id and status in (''confirmed'', ''scheduled'')),
    ''can_cancel'', r.status not in (''cancelled'', ''completed'') and not exists (select 1 from visits where request_id = r.id and status in (''on_the_way'', ''arrived'', ''started'', ''handed_over'', ''completed'')),
    ''cancel_quote'', case when r.status not in (''cancelled'', ''completed'') then refund_quote(r.id, ''customer'') end,
    ''cancelled_by'', r.cancelled_by, ''refund_due'', r.refund_due, ''refunded'', r.refunded_amount,
    ''payment'', jsonb_build_object(');
    if position('refund_due' in src) = 0 then raise exception 'public_track: anchor not found'; end if;
    execute src;
  end if;
end $$;

-- ---------- Event payloads: package, refund ----------
do $$
declare src text;
begin
  select pg_get_functiondef('public.notify_visit_event()'::regprocedure) into src;
  if position('refund_due' in src) = 0 then
    src := replace(src, '''track_token'', r.track_token,',
      '''track_token'', r.track_token, ''sessions'', r.sessions, ''unit_price'', r.unit_price,
                      ''package'', (select name_ar from packages where id = r.package_id),
                      ''refund_due'', r.refund_due, ''refunded'', r.refunded_amount, ''cancelled_by'', r.cancelled_by,
                      ''cancel_reason'', r.cancel_reason, ''session_no'', v.session_no,');
    if position('refund_due' in src) = 0 then raise exception 'notify_visit_event: anchor not found'; end if;
    execute src;
  end if;
  select pg_get_functiondef('public.notify_new_request()'::regprocedure) into src;
  if position('''sessions''' in src) = 0 then
    src := replace(src, '''track_token'',  r.track_token,',
      '''track_token'',  r.track_token,
    ''sessions'',     r.sessions, ''every_days'', r.every_days, ''unit_price'', r.unit_price,
    ''package'',      (select name_ar from packages where id = r.package_id),');
    if position('''sessions''' in src) = 0 then raise exception 'notify_new_request: anchor not found'; end if;
    execute src;
  end if;
end $$;

-- ---------- Grants ----------
revoke all on function refund_quote(uuid, text) from public, anon;
grant execute on function refund_quote(uuid, text) to authenticated, service_role;
revoke all on function cancel_request(uuid, text, text), record_refund(uuid, numeric, text, text) from public, anon;
grant execute on function cancel_request(uuid, text, text), record_refund(uuid, numeric, text, text) to authenticated, service_role;
grant execute on function public_cancel(uuid, text) to anon, authenticated, service_role;
