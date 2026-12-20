-- =========================================================
-- 014: the rest of the plan's back end (20 Dec 2026)
--   Customers : book without an account, track by a private link, rate the visit
--   Nurses    : visit report (required before closing a visit), shift handover, points
--   Admin     : invoices and payments, nurse payouts every 14 days, dashboard numbers
-- Public functions are security definer with strict checks; anon gets nothing else.
-- =========================================================

-- ---------- Tracking link ----------
alter table requests add column if not exists track_token uuid not null default gen_random_uuid();
create unique index if not exists requests_track_token on requests (track_token);
alter table requests add column if not exists customer_note text;

-- ---------- Price shown before booking ----------
create or replace function public_quote(p_service smallint, p_zone smallint, p_urgent boolean default false)
returns table (price numeric, hours numeric, service text)
language sql stable security definer set search_path = public as $$
  select q.total, s.hours, s.name_ar
  from services s cross join lateral quote_price(s.id, p_zone, null, p_urgent) q
  where s.id = p_service and s.active
$$;

-- ---------- Booking from the website (no account needed) ----------
create or replace function public_book(
  p_customer_name text, p_phone text,
  p_patient_name text, p_age smallint, p_gender text, p_address text, p_zone smallint,
  p_service smallint, p_scheduled_at timestamptz, p_urgent boolean default false,
  p_diagnosis text default null, p_allergies text default null, p_note text default null,
  p_promo text default null, p_partner_code text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  c customers; pid uuid; pt partners; r requests; open_count int;
begin
  if v_phone like '20%' and length(v_phone) = 12 then v_phone := '0' || substr(v_phone, 3); end if;
  if v_phone !~ '^01[0125][0-9]{8}$' then raise exception 'رقم الموبايل مش صحيح'; end if;
  if coalesce(trim(p_customer_name), '') = '' or coalesce(trim(p_patient_name), '') = '' or coalesce(trim(p_address), '') = '' then
    raise exception 'الاسم والعنوان مطلوبين';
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

  select * into c from customers where customers.phone = v_phone;
  if c.id is null then
    insert into customers (full_name, phone, source, partner_id)
    values (trim(p_customer_name), v_phone, (case when pt.id is null then 'website' else 'partner' end)::request_source, pt.id)
    returning * into c;
  end if;

  select id into pid from patients
    where customer_id = c.id and lower(trim(full_name)) = lower(trim(p_patient_name)) order by created_at desc limit 1;
  if pid is null then
    insert into patients (customer_id, full_name, age, gender, diagnosis, allergies, address, zone_id)
    values (c.id, trim(p_patient_name), p_age, nullif(p_gender, ''), nullif(trim(p_diagnosis), ''), nullif(trim(p_allergies), ''), trim(p_address), p_zone)
    returning id into pid;
  else
    update patients set address = trim(p_address), zone_id = p_zone,
      age = coalesce(p_age, age), diagnosis = coalesce(nullif(trim(p_diagnosis), ''), diagnosis),
      allergies = coalesce(nullif(trim(p_allergies), ''), allergies)
    where id = pid;
  end if;

  insert into requests (customer_id, patient_id, service_id, source, partner_id, scheduled_at, urgent, promo_code, customer_note)
  values (c.id, pid, p_service, (case when pt.id is null then 'website' else 'partner' end)::request_source, pt.id, p_scheduled_at,
          coalesce(p_urgent, false), nullif(trim(p_promo), ''), nullif(trim(p_note), ''))
  returning * into r;

  return jsonb_build_object('code', r.code, 'token', r.track_token, 'total', r.total, 'discount', r.discount_amount);
end $$;

-- ---------- Tracking page ----------
create or replace function public_track(p_token uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r requests; s services; z zones; v visits; n nurses; rt ratings; ev jsonb;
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
  return jsonb_build_object(
    'code', r.code, 'status', r.status, 'service', s.name_ar, 'hours', s.hours,
    'scheduled_at', r.scheduled_at, 'zone', z.name_ar, 'total', r.total,
    'list_price', r.list_price, 'discount', r.discount_amount,
    'nurse', case when n.id is null then null else jsonb_build_object(
               'name', split_part(n.full_name, ' ', 1), 'gender', n.gender, 'rating', n.rating_avg) end,
    'visit_status', v.status, 'steps', ev,
    'can_rate', r.status = 'completed' and rt.id is null, 'rated', rt.stars);
end $$;

-- ---------- Rating (from the tracking link) ----------
create or replace function public_rate(p_token uuid, p_stars smallint, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r requests; v visits;
begin
  if p_stars not between 1 and 5 then raise exception 'التقييم من 1 لـ 5'; end if;
  select * into r from requests where track_token = p_token;
  if r.id is null or r.status <> 'completed' then raise exception 'التقييم بيتاح بعد الزيارة'; end if;
  select * into v from visits where request_id = r.id and status = 'completed' order by starts_at desc limit 1;
  if exists (select 1 from ratings where visit_id = v.id) then raise exception 'اتقيّمت الزيارة دي قبل كده، شكراً'; end if;
  insert into ratings (visit_id, stars, comment) values (v.id, p_stars, nullif(trim(p_comment), ''));
  update nurses set rating_avg = (select round(avg(rt.stars)::numeric, 1) from ratings rt join visits vv on vv.id = rt.visit_id where vv.nurse_id = v.nurse_id)
    where id = v.nurse_id;
  if p_stars = 5 then perform award_points(v.nurse_id, 'five_star', 10, v.id);
  elsif p_stars <= 2 then
    perform award_points(v.nurse_id, 'low_rating', -10, v.id);
    insert into complaints (visit_id, customer_id, body) values (v.id, r.customer_id, coalesce(nullif(trim(p_comment), ''), 'تقييم ' || p_stars || ' نجوم من غير تعليق'));
  end if;
end $$;

-- ---------- Points ----------
create or replace function award_points(p_nurse uuid, p_reason text, p_points int, p_visit uuid default null)
returns void language sql security definer set search_path = public as $$
  insert into points_ledger (nurse_id, reason, points, visit_id) values (p_nurse, p_reason, p_points, p_visit);
  update nurses set points = greatest(0, points + p_points) where id = p_nurse;
$$;
revoke all on function award_points(uuid, text, int, uuid) from public, anon, authenticated;

-- ---------- Visit report (required before a nurse closes the visit) ----------
create or replace function submit_visit_report(p_visit uuid, p_vitals jsonb default '{}', p_medications jsonb default '[]',
                                               p_notes text default null, p_photos text[] default '{}')
returns uuid language plpgsql security definer set search_path = public as $$
declare v visits; rid uuid;
begin
  select * into v from visits where id = p_visit;
  if v.nurse_id is distinct from current_nurse_id() then raise exception 'الزيارة دي مش بتاعتك'; end if;
  if v.status not in ('arrived', 'started', 'handed_over') then raise exception 'التقرير بيتكتب وإنت عند المريض'; end if;
  if exists (select 1 from unnest(coalesce(p_photos, '{}')) ph where ph not like auth.uid()::text || '/%') then raise exception 'صورة مش صحيحة'; end if;
  insert into shift_reports (visit_id, nurse_id, vitals, medications, notes, photo_paths)
  values (p_visit, v.nurse_id, coalesce(p_vitals, '{}'), coalesce(p_medications, '[]'), nullif(trim(p_notes), ''), coalesce(p_photos, '{}'))
  returning id into rid;
  return rid;
end $$;

-- ---------- Shift handover (12/24-hour shifts) ----------
create or replace function submit_handover(p_visit uuid, p_condition patient_condition, p_next_todo text,
                                           p_summary text default null, p_last_dose jsonb default null,
                                           p_next_dose jsonb default null, p_supplies_low text[] default '{}')
returns uuid language plpgsql security definer set search_path = public as $$
declare v visits; hid uuid; pt uuid;
begin
  select * into v from visits where id = p_visit;
  if v.nurse_id is distinct from current_nurse_id() then raise exception 'الزيارة دي مش بتاعتك'; end if;
  if coalesce(trim(p_next_todo), '') = '' then raise exception 'اكتب المطلوب من الممرض اللي بعدك'; end if;
  insert into handovers (visit_id, nurse_id, condition, last_dose, next_dose, supplies_low, next_nurse_todo, shift_summary)
  values (p_visit, v.nurse_id, p_condition, p_last_dose, p_next_dose, coalesce(p_supplies_low, '{}'), trim(p_next_todo), nullif(trim(p_summary), ''))
  on conflict (visit_id) do update set condition = excluded.condition, last_dose = excluded.last_dose, next_dose = excluded.next_dose,
    supplies_low = excluded.supplies_low, next_nurse_todo = excluded.next_nurse_todo, shift_summary = excluded.shift_summary
  returning id into hid;
  if cardinality(coalesce(p_supplies_low, '{}')) > 0 then
    select patient_id into pt from requests where id = v.request_id;
    insert into supply_alerts (handover_id, patient_id, items) values (hid, pt, p_supplies_low);
  end if;
  return hid;
end $$;

-- ---------- Closing a visit: report first, then points ----------
create or replace function complete_visit(p_visit uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v visits; on_time boolean;
begin
  select * into v from visits where id = p_visit for update;
  if v.id is null then raise exception 'Visit not found'; end if;
  if not (is_staff() or v.nurse_id = current_nurse_id()) then
    raise exception 'Only the assigned nurse or management can close this visit';
  end if;
  if v.status = 'completed' then return; end if;
  if not is_staff() then
    if v.status not in ('started', 'handed_over') then raise exception 'الزيارة لازم تكون بدأت قبل ما تتقفل'; end if;
    if not exists (select 1 from shift_reports where visit_id = p_visit) then raise exception 'اكتب تقرير الزيارة الأول'; end if;
  end if;
  update visits set status = 'completed' where id = p_visit;
  insert into visit_events (visit_id, request_id, type, actor_id) values (p_visit, v.request_id, 'completed', auth.uid());
  on_time := coalesce(v.late_minutes, 0) <= 10;
  perform award_points(v.nurse_id, case when on_time then 'on_time_complete' else 'late' end, case when on_time then 5 else -5 end, p_visit);
  if not exists (select 1 from visits where request_id = v.request_id and status not in ('completed', 'cancelled', 'no_show')) then
    update requests set status = 'completed' where id = v.request_id and status <> 'completed';
  end if;
end $$;

-- ---------- Invoices: one per completed request; management records payment ----------
create unique index if not exists invoices_request on invoices (request_id);
create or replace function make_invoice() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'completed' and old.status is distinct from 'completed' then
    insert into invoices (request_id, amount) values (new.id, coalesce(new.total, 0)) on conflict (request_id) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists requests_invoice on requests;
create trigger requests_invoice after update of status on requests for each row execute function make_invoice();

alter table invoices add column if not exists collected_by_nurse boolean not null default false;

create or replace function record_payment(p_request uuid, p_amount numeric, p_method text, p_by_nurse boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare i invoices;
begin
  if not is_staff() then raise exception 'Only management can record payments'; end if;
  if p_method not in ('cash', 'instapay', 'transfer', 'card') then raise exception 'طريقة دفع مش معروفة'; end if;
  select * into i from invoices where request_id = p_request for update;
  if i.id is null then
    insert into invoices (request_id, amount) select id, coalesce(total, 0) from requests where id = p_request returning * into i;
  end if;
  update invoices set paid_amount = least(amount, paid_amount + p_amount), method = p_method,
    collected_by_nurse = p_by_nurse, paid_at = case when paid_amount + p_amount >= amount then now() else paid_at end
  where id = i.id;
end $$;

-- ---------- Payouts every 14 days ----------
create or replace function cycle_bounds(p_day date default null, out cycle_start date, out cycle_end date)
language plpgsql stable as $$
declare days int := setting_int('payout_cycle_days', 14); epoch date := date '2026-01-04';
        d date := coalesce(p_day, (now() at time zone 'Africa/Cairo')::date);
begin
  cycle_start := epoch + ((d - epoch) / days) * days;
  cycle_end := cycle_start + days - 1;
end $$;

-- Builds (or refreshes, if not paid yet) every nurse's payout for the cycle containing p_day.
-- Cash a nurse collected from customers is deducted, since she already holds it.
create or replace function generate_payouts(p_day date default null)
returns int language plpgsql security definer set search_path = public as $$
declare b record; n int := 0; row record;
begin
  if not is_staff() and current_user not in ('postgres', 'supabase_admin') then raise exception 'Only management'; end if;
  select * into b from cycle_bounds(p_day);
  for row in
    select v.nurse_id,
           sum(r.nurse_amount) as gross,
           coalesce(sum(i.paid_amount) filter (where i.collected_by_nurse), 0) as cash_held
    from visits v
    join requests r on r.id = v.request_id
    left join invoices i on i.request_id = r.id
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

create or replace function mark_payout_paid(p_payout uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Only management'; end if;
  update payouts set status = 'paid', paid_at = now() where id = p_payout and status <> 'paid';
end $$;

-- Every night at 23:55 Cairo time the current cycle is refreshed (management can also press the button)
select cron.unschedule(jobid) from cron.job where jobname = 'qareeb-payouts';
select cron.schedule('qareeb-payouts', '55 21 * * *', 'select public.generate_payouts();');

-- ---------- Admin dashboard numbers ----------
create or replace function admin_dashboard()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare today date := (now() at time zone 'Africa/Cairo')::date; m date := date_trunc('month', today)::date; res jsonb;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  select jsonb_build_object(
    'today_requests',   (select count(*) from requests where (created_at at time zone 'Africa/Cairo')::date = today),
    'today_visits',     (select count(*) from visits where (starts_at at time zone 'Africa/Cairo')::date = today and status <> 'cancelled'),
    'active_now',       (select count(*) from visits where status in ('on_the_way', 'arrived', 'started')),
    'need_action',      (select count(*) from requests where status in ('new', 'nurse_accepted')),
    'waiting_nurse',    (select count(*) from requests where status = 'offered'),
    'month_completed',  (select count(*) from requests where status = 'completed' and scheduled_at >= m),
    'month_revenue',    (select coalesce(sum(total), 0) from requests where status = 'completed' and scheduled_at >= m),
    'month_company',    (select coalesce(sum(company_amount), 0) from requests where status = 'completed' and scheduled_at >= m),
    'month_nurses',     (select coalesce(sum(nurse_amount), 0) from requests where status = 'completed' and scheduled_at >= m),
    'month_partners',   (select coalesce(sum(partner_amount), 0) from requests where status = 'completed' and scheduled_at >= m),
    'unpaid_invoices',  (select coalesce(sum(amount - paid_amount), 0) from invoices where paid_amount < amount),
    'commissions_owed', (select coalesce(sum(amount), 0) from commissions where not settled),
    'payouts_open',     (select coalesce(sum(net), 0) from payouts where status <> 'paid'),
    'nurses_active',    (select count(*) from nurses where status = 'approved'),
    'nurses_available_today', (select count(*) from availability where day = today and (quick or shift_12 or shift_24)),
    'rating_avg',       (select round(avg(stars)::numeric, 1) from ratings where created_at >= m),
    'open_complaints',  (select count(*) from complaints where status <> 'closed'),
    'cancel_rate',      (select round(100.0 * count(*) filter (where status = 'cancelled') / nullif(count(*), 0), 1) from requests where created_at >= m)
  ) into res;
  return res;
end $$;

-- ---------- Grants ----------
revoke all on function public_quote(smallint, smallint, boolean) from public;
revoke all on function public_book(text, text, text, smallint, text, text, smallint, smallint, timestamptz, boolean, text, text, text, text, text) from public;
revoke all on function public_track(uuid) from public;
revoke all on function public_rate(uuid, smallint, text) from public;
grant execute on function public_quote(smallint, smallint, boolean) to anon, authenticated;
grant execute on function public_book(text, text, text, smallint, text, text, smallint, smallint, timestamptz, boolean, text, text, text, text, text) to anon, authenticated;
grant execute on function public_track(uuid) to anon, authenticated;
grant execute on function public_rate(uuid, smallint, text) to anon, authenticated;

revoke all on function submit_visit_report(uuid, jsonb, jsonb, text, text[]) from public, anon;
revoke all on function submit_handover(uuid, patient_condition, text, text, jsonb, jsonb, text[]) from public, anon;
revoke all on function record_payment(uuid, numeric, text, boolean) from public, anon;
revoke all on function generate_payouts(date) from public, anon;
revoke all on function mark_payout_paid(uuid) from public, anon;
revoke all on function admin_dashboard() from public, anon;
grant execute on function submit_visit_report(uuid, jsonb, jsonb, text, text[]), submit_handover(uuid, patient_condition, text, text, jsonb, jsonb, text[]),
  record_payment(uuid, numeric, text, boolean), generate_payouts(date), mark_payout_paid(uuid), admin_dashboard(), cycle_bounds(date)
  to authenticated, service_role;
