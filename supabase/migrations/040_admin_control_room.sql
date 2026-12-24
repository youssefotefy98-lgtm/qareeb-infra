-- Management control room: one ordered to-do list, one search box, the customers file and the reports page.
-- Read-only functions. Nothing here changes a request, a price or a payment.

-- ---------- What needs management now, most urgent first ----------
-- level: 3 = someone is waiting at a door or in danger, 2 = a customer or nurse is waiting on us, 1 = today, not this minute
-- since = when the item started waiting. Event types are compared as text so new ones can be added by later migrations.
create or replace function admin_queue()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare res jsonb; today date := (now() at time zone 'Africa/Cairo')::date;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  with req as (
    select r.*, p.full_name as patient, c.full_name as customer, c.phone as customer_phone, s.name_ar as service,
           coalesce(r.deposit_due, 0) > coalesce(r.paid_amount, 0) and r.payment_status <> 'waived' as needs_deposit
    from requests r
    left join patients p on p.id = r.patient_id
    left join customers c on c.id = r.customer_id
    left join services s on s.id = r.service_id
  ), stage as (
    select id, case
      when status in ('new', 'offered', 'nurse_accepted') and price_confirmed_at is null then 'price'
      when status in ('new', 'offered') then 'nurse'
      when status = 'nurse_accepted' and needs_deposit then 'deposit'
      when status = 'nurse_accepted' then 'confirm'
      when status = 'confirmed' then 'upcoming'
      when status = 'in_progress' then 'active' end as key
    from req where status not in ('completed', 'cancelled')
  ), v as (
    select v.*, n.full_name as nurse, n.phone as nurse_phone, r.code, r.patient, r.service
    from visits v join req r on r.id = v.request_id left join nurses n on n.id = v.nurse_id
    where r.status <> 'cancelled'
  ), items as (
    -- a nurse pressed the emergency button, or reported a problem or a delay, and the visit is still open
    select distinct on (e.visit_id, e.type::text)
           case e.type::text when 'emergency' then 'emergency' when 'nurse_problem' then 'problem' else 'nurse_late' end as kind,
           case when e.type::text = 'nurse_late' then 2 else 3 end as level,
           v.request_id, v.code, v.patient as title, concat_ws(' · ', v.nurse, nullif(e.note, '')) as detail, v.nurse_phone as phone, e.at as since, null::uuid as ref
    from visit_events e join v on v.id = e.visit_id
    where e.type::text in ('emergency', 'nurse_problem', 'nurse_late') and e.at > now() - interval '24 hours'
      and v.status not in ('completed', 'cancelled', 'no_show')
    union all
    select 'not_moving', 3, v.request_id, v.code, v.patient, v.nurse, v.nurse_phone, v.starts_at, v.id from v
    where v.status in ('scheduled', 'confirmed') and v.nurse_id is not null
      and v.starts_at between now() - interval '12 hours' and now() + make_interval(mins => setting_int('not_moving_alert_minutes', 30))
    union all
    select 'no_nurse_session', case when v.starts_at < now() + interval '24 hours' then 3 else 2 end, v.request_id, v.code, v.patient, v.service, null, v.starts_at, v.id from v
    where v.status in ('scheduled', 'confirmed') and v.nurse_id is null and v.starts_at between now() - interval '12 hours' and now() + interval '3 days'
      and not exists (select 1 from shift_claims sc where sc.visit_id = v.id and sc.status = 'pending')
    union all
    select 'claim', 2, v.request_id, v.code, v.patient, string_agg(n.full_name, '، ' order by sc.created_at), null, min(sc.created_at), v.id
    from shift_claims sc join v on v.id = sc.visit_id join nurses n on n.id = sc.nurse_id
    where sc.status = 'pending' and v.status in ('scheduled', 'confirmed') group by v.request_id, v.code, v.patient, v.id
    union all
    select 'payment', 2, r.id, r.code, r.customer, p.amount::text, r.customer_phone, p.created_at, p.id
    from payments p join req r on r.id = p.request_id where p.status = 'pending'
    union all
    select 'confirm', case when r.scheduled_at < now() + interval '2 hours' then 3 else 2 end, r.id, r.code, r.patient,
           (select n.full_name from offers o join nurses n on n.id = o.nurse_id where o.request_id = r.id and o.status = 'accepted' limit 1), null,
           coalesce((select max(o.responded_at) from offers o where o.request_id = r.id and o.status = 'accepted'), r.updated_at), null
    from req r join stage st on st.id = r.id and st.key = 'confirm'
    union all
    select 'price', case when r.urgent then 3 else 2 end, r.id, r.code, r.patient, r.service, r.customer_phone, r.created_at, null
    from req r join stage st on st.id = r.id and st.key = 'price'
    union all
    select 'pick_nurse', case when r.urgent or r.scheduled_at < now() + interval '3 hours' then 3 else 2 end, r.id, r.code, r.patient, r.service, null,
           coalesce((select max(coalesce(o.responded_at, o.expires_at, o.sent_at)) from offers o where o.request_id = r.id), r.created_at), null
    from req r where r.status = 'new' and r.price_confirmed_at is not null
    union all
    select 'no_reply', 2, r.id, r.code, r.patient, count(*)::text, null, min(o.sent_at), null
    from req r join offers o on o.request_id = r.id and o.status = 'sent'
    where r.status = 'offered' and r.price_confirmed_at is not null
    group by r.id, r.code, r.patient having min(o.sent_at) < now() - make_interval(mins => setting_int('offer_whatsapp_after_minutes', 30))
    union all
    select 'deposit', 1, r.id, r.code, r.customer, (r.deposit_due - r.paid_amount)::text, r.customer_phone, r.price_confirmed_at, null
    from req r join stage st on st.id = r.id and st.key = 'deposit'
    where r.price_confirmed_at < now() - interval '2 hours'
      and not exists (select 1 from payments p where p.request_id = r.id and p.status = 'pending')
    union all
    select 'refund', 2, r.id, r.code, r.customer, (r.refund_due - r.refunded_amount)::text, r.customer_phone, coalesce(r.cancelled_at, r.updated_at), null
    from req r where coalesce(r.refund_due, 0) > coalesce(r.refunded_amount, 0)
    union all
    select 'balance', 1, r.id, r.code, r.customer, (r.total - r.paid_amount - r.refunded_amount)::text, r.customer_phone, r.updated_at, null
    from req r where r.status = 'completed' and r.total > r.paid_amount + r.refunded_amount and r.payment_status <> 'waived'   -- money given back is not a debt
    union all
    select 'complaint', 2, vv.request_id, r.code, c.full_name, k.body, c.phone, k.created_at, k.id
    from complaints k left join customers c on c.id = k.customer_id left join visits vv on vv.id = k.visit_id left join requests r on r.id = vv.request_id
    where k.status <> 'closed'
    union all
    select 'docs', 2, null, null, n.full_name, null, n.phone, coalesce((select max(d.uploaded_at) from nurse_documents d where d.nurse_id = n.id), n.created_at), n.id
    from nurses n where n.docs_status = 'pending' and n.status not in ('banned', 'removed')
    union all
    select case when a.interview_at < now() then 'interview_result' else 'interview' end, 1, null, null, a.full_name, null, a.phone, a.interview_at, a.id
    from applicants a where a.stage = 'interview' and (a.interview_at at time zone 'Africa/Cairo')::date <= today
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.level desc, i.since) from items i), '[]'),
    'stages', coalesce((select jsonb_object_agg(key, n) from (select key, count(*) n from stage group by key) x), '{}'),
    'today', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'request_id', v.request_id, 'code', v.code, 'patient', v.patient, 'service', v.service,
        'nurse', v.nurse, 'status', v.status, 'starts_at', v.starts_at) order by v.starts_at)
      from v where (v.starts_at at time zone 'Africa/Cairo')::date = today and v.status <> 'cancelled'), '[]')
  ) into res;
  return res;
end $$;

-- ---------- Search from any page: code, name or phone ----------
create or replace function admin_search(p_q text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t text := trim(coalesce(p_q, '')); d text; k text; res jsonb;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  t := translate(t, '٠١٢٣٤٥٦٧٨٩', '0123456789');
  d := regexp_replace(t, '[^0-9]', '', 'g');
  if d like '20%' and length(d) > 10 then d := substr(d, 2); end if;                -- +2010… is stored as 010…
  if length(t) < 2 and d = '' then return '{"requests": [], "customers": [], "nurses": []}'; end if;
  k := '%' || replace(replace(replace(t, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  select jsonb_build_object(
    'requests', coalesce((select jsonb_agg(x) from (
      select r.id, r.code, r.status, r.scheduled_at, p.full_name as patient, c.full_name as customer, s.name_ar as service
      from requests r left join patients p on p.id = r.patient_id left join customers c on c.id = r.customer_id left join services s on s.id = r.service_id
      where (d <> '' and r.code::text = d) or p.full_name ilike k or c.full_name ilike k or (length(d) >= 4 and c.phone like '%' || d || '%')
      order by (d <> '' and r.code::text = d) desc, r.created_at desc limit 6) x), '[]'),
    'customers', coalesce((select jsonb_agg(x) from (
      select c.id, c.full_name, c.phone from customers c
      where c.full_name ilike k or (length(d) >= 4 and c.phone like '%' || d || '%') order by c.created_at desc limit 5) x), '[]'),
    'nurses', coalesce((select jsonb_agg(x) from (
      select n.id, n.full_name, n.phone, n.status from nurses n
      where n.status <> 'removed' and (n.full_name ilike k or (length(d) >= 4 and n.phone like '%' || d || '%')) order by n.full_name limit 5) x), '[]')
  ) into res;
  return res;
end $$;

-- ---------- Customers with their history in one line ----------
create or replace function admin_customers(p_q text default null, p_filter text default 'all', p_limit integer default 50, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t text := translate(trim(coalesce(p_q, '')), '٠١٢٣٤٥٦٧٨٩', '0123456789'); d text; k text; res jsonb;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  d := regexp_replace(t, '[^0-9]', '', 'g');
  if d like '20%' and length(d) > 10 then d := substr(d, 2); end if;
  k := '%' || replace(replace(replace(t, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  with base as (
    select c.id, c.full_name, c.phone, c.source, c.created_at, pr.name as partner,
      count(r.id) as requests, count(r.id) filter (where r.status = 'completed') as completed,
      count(r.id) filter (where r.status not in ('completed', 'cancelled')) as open,
      coalesce(sum(r.paid_amount), 0) as paid,                                   -- already net of refunds
      coalesce(sum(r.total - r.paid_amount - r.refunded_amount) filter (where r.status = 'completed' and r.total > r.paid_amount + r.refunded_amount and r.payment_status <> 'waived'), 0) as owes,
      max(r.created_at) as last_request,
      (select count(*) from complaints q where q.customer_id = c.id and q.status <> 'closed') as complaints
    from customers c left join requests r on r.customer_id = c.id left join partners pr on pr.id = c.partner_id
    where t = '' or c.full_name ilike k or (length(d) >= 4 and c.phone like '%' || d || '%')
    group by c.id, pr.name
  ), f as (
    select * from base where case p_filter when 'open' then open > 0 when 'repeat' then completed > 1 when 'owes' then owes > 0
      when 'complaints' then complaints > 0 else true end
  )
  select jsonb_build_object('total', (select count(*) from f),
    'rows', coalesce((select jsonb_agg(x) from (select * from f order by last_request desc nulls last, created_at desc
      limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) x), '[]')) into res;
  return res;
end $$;

-- ---------- Reports for a period, with the period before it for comparison ----------
create or replace function admin_reports(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare res jsonb; days integer := p_to - p_from + 1;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  if p_from is null or p_to is null or days < 1 or days > 400 then raise exception 'الفترة مش مظبوطة'; end if;
  with r as (
    select q.*, (q.created_at at time zone 'Africa/Cairo')::date as made, (q.scheduled_at at time zone 'Africa/Cairo')::date as due
    from requests q where (q.created_at at time zone 'Africa/Cairo')::date between p_from - days and p_to
       or (q.scheduled_at at time zone 'Africa/Cairo')::date between p_from - days and p_to
  ), sums as (
    select w.k,
      count(*) filter (where made between w.a and w.b) as requests,
      count(*) filter (where made between w.a and w.b and status = 'cancelled') as cancelled,
      count(*) filter (where due between w.a and w.b and status = 'completed') as completed,
      coalesce(sum(total) filter (where due between w.a and w.b and status = 'completed'), 0) as revenue,
      coalesce(sum(nurse_amount) filter (where due between w.a and w.b and status = 'completed'), 0) as nurses,
      coalesce(sum(partner_amount) filter (where due between w.a and w.b and status = 'completed'), 0) as partners,
      coalesce(sum(company_amount) filter (where due between w.a and w.b and status = 'completed'), 0) as company
    from (values ('now', p_from, p_to), ('before', p_from - days, p_from - 1)) w(k, a, b) left join r on true group by w.k
  ), made as (select * from r where made between p_from and p_to)
  select jsonb_build_object(
    'now', (select to_jsonb(s) - 'k' from sums s where k = 'now'),
    'before', (select to_jsonb(s) - 'k' from sums s where k = 'before'),
    'days', (select jsonb_agg(jsonb_build_object('day', g::date,
        'requests', (select count(*) from r where r.made = g::date),
        'revenue', (select coalesce(sum(total), 0) from r where r.due = g::date and status = 'completed')) order by g)
      from generate_series(p_from, p_to, interval '1 day') g),
    'funnel', (select jsonb_build_object('requests', count(*), 'priced', count(*) filter (where price_confirmed_at is not null),
        'accepted', count(*) filter (where exists (select 1 from offers o where o.request_id = made.id and o.status in ('accepted', 'confirmed'))),
        'confirmed', count(*) filter (where exists (select 1 from offers o where o.request_id = made.id and o.status = 'confirmed')),
        'completed', count(*) filter (where status = 'completed')) from made),
    'sources', coalesce((select jsonb_agg(x order by n desc) from (select source::text as key, count(*) n, count(*) filter (where status = 'completed') as done from made group by 1) x), '[]'),
    'services', coalesce((select jsonb_agg(x order by n desc) from (select s.name_ar as key, count(*) n, coalesce(sum(m.total) filter (where m.status = 'completed'), 0) as revenue
        from made m join services s on s.id = m.service_id group by 1) x), '[]'),
    'areas', coalesce((select jsonb_agg(x order by n desc) from (select coalesce(nullif(p.district, ''), z.name_ar, 'مش محددة') as key, count(*) n
        from made m join patients p on p.id = m.patient_id left join zones z on z.id = p.zone_id group by 1 order by 2 desc limit 10) x), '[]'),
    'cancel_reasons', coalesce((select jsonb_agg(x order by n desc) from (select coalesce(nullif(cancel_reason, ''), 'من غير سبب') as key, count(*) n
        from made where status = 'cancelled' group by 1 order by 2 desc limit 6) x), '[]'),
    'nurses', coalesce((select jsonb_agg(x order by visits desc, full_name) from (
        select n.id, n.full_name,
          (select count(*) from visits v where v.nurse_id = n.id and v.status = 'completed' and (v.starts_at at time zone 'Africa/Cairo')::date between p_from and p_to) as visits,
          (select count(*) from visits v where v.nurse_id = n.id and v.late_minutes > 10 and (v.starts_at at time zone 'Africa/Cairo')::date between p_from and p_to) as late,
          (select count(*) from offers o where o.nurse_id = n.id and (o.sent_at at time zone 'Africa/Cairo')::date between p_from and p_to) as offers,
          (select count(*) from offers o where o.nurse_id = n.id and o.status in ('accepted', 'confirmed') and (o.sent_at at time zone 'Africa/Cairo')::date between p_from and p_to) as accepted,
          (select round(avg(g.stars), 1) from ratings g join visits v on v.id = g.visit_id where v.nurse_id = n.id and (g.created_at at time zone 'Africa/Cairo')::date between p_from and p_to) as rating
        from nurses n where n.status in ('approved', 'due_payment')) x), '[]')
  ) into res;
  return res;
end $$;

revoke all on function admin_queue(), admin_search(text), admin_customers(text, text, integer, integer), admin_reports(date, date) from public, anon;
grant execute on function admin_queue(), admin_search(text), admin_customers(text, text, integer, integer), admin_reports(date, date) to authenticated, service_role;
