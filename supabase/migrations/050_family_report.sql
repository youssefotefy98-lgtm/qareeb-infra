-- =========================================================
-- 050: the visit report reaches the family, and an urgent patient reaches management
--
-- 1. The nurse says how the patient is (stable / needs follow up / urgent) after every visit, not only shifts.
-- 2. The family reads the report of every finished visit on the tracking page: readings, treatment, notes and condition.
--    Photos, and what the nurse wrote for management only, are not in it.
-- 3. Reports written before this version have no condition. Their nurses did not know the family would read them,
--    so only management sees those.
-- 4. An urgent patient alerts management at once and stays first in the to-do list until someone marks it followed up.
-- =========================================================

alter type visit_event_type add value if not exists 'patient_urgent';
alter type visit_event_type add value if not exists 'patient_urgent_closed';

alter table shift_reports
  add column if not exists condition    patient_condition,
  add column if not exists private_note text;                 -- for management only
alter table visits
  add column if not exists urgent_at        timestamptz,
  add column if not exists urgent_closed_at timestamptz,
  add column if not exists urgent_closed_by uuid references profiles(id);

-- nobody signs in as a customer: families read through family_reports() below, which leaves out the photos and the note
drop policy if exists customer_reports on shift_reports;

-- ---------- Urgent patient ----------
-- once per visit, however many times the report is sent
create or replace function flag_patient_urgent(p_visit uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v visits;
begin
  update visits set urgent_at = now() where id = p_visit and urgent_at is null returning * into v;
  if v.id is null then return; end if;
  insert into visit_events (visit_id, request_id, type, actor_id, note)
  values (v.id, v.request_id, 'patient_urgent', auth.uid(), left(nullif(trim(p_note), ''), 300));
end $$;
revoke all on function flag_patient_urgent(uuid, text) from public, anon, authenticated;

create or replace function close_patient_urgent(p_visit uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v visits;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  update visits set urgent_closed_at = now(), urgent_closed_by = auth.uid()
    where id = p_visit and urgent_at is not null and urgent_closed_at is null returning * into v;
  if v.id is null then return; end if;      -- someone else closed it a moment ago
  insert into visit_events (visit_id, request_id, type, actor_id) values (v.id, v.request_id, 'patient_urgent_closed', auth.uid());
end $$;
revoke all on function close_patient_urgent(uuid) from public, anon;
grant execute on function close_patient_urgent(uuid) to authenticated, service_role;

-- ---------- The report ----------
-- dropped first: two versions of one name would make the call ambiguous. A page opened before the update still works.
drop function if exists submit_visit_report(uuid, jsonb, jsonb, text, text[]);
create or replace function submit_visit_report(p_visit uuid, p_vitals jsonb default '{}', p_medications jsonb default '[]',
                                               p_notes text default null, p_photos text[] default '{}',
                                               p_condition patient_condition default null, p_private_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v visits; rid uuid; v_private text := left(nullif(trim(p_private_note), ''), 2000);
begin
  select * into v from visits where id = p_visit;
  if v.nurse_id is distinct from current_nurse_id() then raise exception 'الزيارة دي مش بتاعتك'; end if;
  if v.status not in ('arrived', 'started', 'handed_over') then raise exception 'التقرير بيتكتب وإنت عند المريض'; end if;
  if exists (select 1 from unnest(coalesce(p_photos, '{}')) ph where ph not like auth.uid()::text || '/%') then raise exception 'صورة مش صحيحة'; end if;
  insert into shift_reports (visit_id, nurse_id, vitals, medications, notes, photo_paths, condition, private_note)
  values (p_visit, v.nurse_id, coalesce(p_vitals, '{}'), coalesce(p_medications, '[]'), nullif(trim(p_notes), ''), coalesce(p_photos, '{}'), p_condition, v_private)
  returning id into rid;
  if p_condition = 'urgent' then perform flag_patient_urgent(p_visit, coalesce(v_private, p_notes)); end if;
  return rid;
end $$;
revoke all on function submit_visit_report(uuid, jsonb, jsonb, text, text[], patient_condition, text) from public, anon;
grant execute on function submit_visit_report(uuid, jsonb, jsonb, text, text[], patient_condition, text) to authenticated, service_role;

-- a shift handed over as urgent alerts too, whichever version of the page sent it
do $$
declare src text := pg_get_functiondef('public.submit_handover(uuid,patient_condition,text,text,jsonb,jsonb,text[])'::regprocedure);
begin
  if position('flag_patient_urgent' in src) = 0 then
    src := replace(src, 'returning id into hid;', E'returning id into hid;\n  if p_condition = ''urgent'' then perform flag_patient_urgent(p_visit, p_summary); end if;');
    if position('flag_patient_urgent' in src) = 0 then raise exception 'submit_handover: anchor not found'; end if;
    execute src;
  end if;
end $$;

-- what the family reads: the latest report of each finished visit, newest first
create or replace function family_reports(p_request uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'session_no', x.session_no, 'at', x.starts_at, 'nurse', split_part(x.full_name, ' ', 1),
           'condition', x.condition, 'vitals', x.vitals, 'notes', x.notes,
           'medications', (select coalesce(jsonb_agg(m ->> 'name'), '[]') from jsonb_array_elements(case jsonb_typeof(x.medications) when 'array' then x.medications else '[]' end) m where m ->> 'name' <> ''))
         order by x.starts_at desc), '[]')
  from (
    select distinct on (v.id) v.id, v.session_no, v.starts_at, n.full_name, sr.condition, sr.vitals, sr.notes, sr.medications
    from visits v join shift_reports sr on sr.visit_id = v.id left join nurses n on n.id = sr.nurse_id
    where v.request_id = p_request and v.status = 'completed'
    order by v.id, sr.recorded_at desc
  ) x where x.condition is not null
$$;
revoke all on function family_reports(uuid) from public, anon, authenticated;

-- same as 030 plus the reports
create or replace function public_track(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t jsonb; r requests; cur visits; n nurses; ev jsonb; live boolean;
begin
  t := public_track_full(p_token);
  if t is null then return null; end if;
  select * into r from requests where track_token = p_token;
  -- the session that matters now: the one under way, else the next one, else the last one done
  select * into cur from visits where request_id = r.id and status not in ('cancelled', 'no_show')
    order by case when status in ('on_the_way', 'arrived', 'started', 'handed_over') then 0
                  when status in ('confirmed', 'scheduled') then 1 else 2 end,
             case when status in ('confirmed', 'scheduled') then starts_at end,
             starts_at desc
    limit 1;
  if r.status in ('confirmed', 'in_progress', 'completed') then select * into n from nurses where id = cur.nurse_id; end if;
  select coalesce(jsonb_object_agg(x.type, to_char(x.at at time zone 'Africa/Cairo', 'HH24:MI')), '{}') into ev
    from (select distinct on (type) type::text as type, at from visit_events
          where request_id = r.id
            and ((type::text in ('on_the_way', 'arrived', 'started', 'completed') and visit_id = cur.id)
                 or type::text in ('admin_confirmed', 'price_set', 'nurse_accepted'))
          order by type, at desc) x;
  live := cur.status in ('confirmed', 'scheduled', 'on_the_way', 'arrived') and r.status <> 'cancelled';
  return t || jsonb_build_object(
    'price_confirmed', r.price_confirmed_at is not null, 'price_note', r.price_note, 'estimate', r.estimate_total,
    'nurse', case when n.id is null then null else jsonb_build_object(
               'name', split_part(n.full_name, ' ', 1), 'gender', n.gender, 'rating', n.rating_avg,
               'category', n.category, 'avatar', n.avatar_path) end,
    'visit_status', cur.status, 'visit_at', cur.starts_at, 'session_no', cur.session_no, 'steps', ev,
    'received_at', r.created_at,
    'nurse_found', r.status not in ('new', 'offered', 'cancelled'),
    'eta_at', case when live and cur.status <> 'arrived' then cur.eta_at end,
    'late', live and cur.status <> 'arrived' and cur.late_notices > 0,
    'door_code', case when live and n.id is not null then cur.door_code end,
    'reports', family_reports(r.id));
end $$;
grant execute on function public_track(uuid) to anon, authenticated;

-- the next nurse sees the condition after every visit, not only after a shift
do $$
declare src text := pg_get_functiondef('public.my_patient_history(uuid)'::regprocedure);
begin
  if position('sr.condition' in src) = 0 then
    src := replace(src, 'h.condition::text', 'coalesce(sr.condition, h.condition)::text');
    if position('sr.condition' in src) = 0 then raise exception 'my_patient_history: anchor not found'; end if;
    execute src;
  end if;
end $$;

-- ---------- Messages: say "the report is on the link" only when the family really finds one there ----------
do $$
declare src text := pg_get_functiondef('public.notify_visit_event()'::regprocedure);
begin
  if position('family_report' in src) = 0 then
    src := replace(src, '''track_token'', r.track_token,', '''track_token'', r.track_token,
                      ''family_report'', exists (select 1 from visits x join shift_reports sr on sr.visit_id = x.id
                         where x.request_id = r.id and (v.id is null or x.id = v.id) and x.status = ''completed'' and sr.condition is not null),
                      ''patient_urgent'', v.urgent_at is not null and v.urgent_closed_at is null,');
    if position('family_report' in src) = 0 then raise exception 'notify_visit_event: anchor not found'; end if;
    execute src;
  end if;
end $$;

-- ---------- Management's to-do list ----------
-- same as 041 plus the urgent patients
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
    -- the nurse wrote that the patient is urgent: stays, even after the visit or the request ends, until someone marks it followed up
    select 'patient_urgent' as kind, 3 as level, v.request_id, r.code, r.patient as title,
           concat_ws(' · ', n.full_name, left(coalesce(rep.private_note, rep.notes), 160)) as detail, r.customer_phone as phone, v.urgent_at as since, v.id::text as ref
    from visits v join req r on r.id = v.request_id left join nurses n on n.id = v.nurse_id
    left join lateral (select x.notes, x.private_note from shift_reports x where x.visit_id = v.id order by x.recorded_at desc limit 1) rep on true
    where v.urgent_at is not null and v.urgent_closed_at is null
    union all
    -- a nurse pressed the emergency button, or reported a problem or a delay, and the visit is still open
    (select distinct on (e.visit_id, e.type::text)
           case e.type::text when 'emergency' then 'emergency' when 'nurse_problem' then 'problem' else 'nurse_late' end as kind,
           case when e.type::text = 'nurse_late' then 2 else 3 end as level,
           v.request_id, v.code, v.patient as title, concat_ws(' · ', v.nurse, nullif(e.note, '')) as detail, v.nurse_phone as phone, e.at as since, null::text as ref
    from visit_events e join v on v.id = e.visit_id
    where e.type::text in ('emergency', 'nurse_problem', 'nurse_late') and e.at > now() - interval '24 hours'
      and v.status not in ('completed', 'cancelled', 'no_show'))
    union all
    select 'not_moving', 3, v.request_id, v.code, v.patient, v.nurse, v.nurse_phone, v.starts_at, v.id::text from v
    where v.status in ('scheduled', 'confirmed') and v.nurse_id is not null
      and v.starts_at between now() - interval '12 hours' and now() + make_interval(mins => setting_int('not_moving_alert_minutes', 30))
    union all
    select 'no_nurse_session', case when v.starts_at < now() + interval '24 hours' then 3 else 2 end, v.request_id, v.code, v.patient, v.service, null, v.starts_at, v.id::text from v
    where v.status in ('scheduled', 'confirmed') and v.nurse_id is null and v.starts_at between now() - interval '12 hours' and now() + interval '3 days'
      and not exists (select 1 from shift_claims sc where sc.visit_id = v.id and sc.status = 'pending')
    union all
    select 'claim', 2, v.request_id, v.code, v.patient, string_agg(n.full_name, '، ' order by sc.created_at), null, min(sc.created_at), v.id::text
    from shift_claims sc join v on v.id = sc.visit_id join nurses n on n.id = sc.nurse_id
    where sc.status = 'pending' and v.status in ('scheduled', 'confirmed') group by v.request_id, v.code, v.patient, v.id
    union all
    select 'payment', 2, r.id, r.code, r.customer, p.amount::text, r.customer_phone, p.created_at, p.id::text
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
    select 'complaint', 2, vv.request_id, r.code, c.full_name, k.body, c.phone, k.created_at, k.id::text
    from complaints k left join customers c on c.id = k.customer_id left join visits vv on vv.id = k.visit_id left join requests r on r.id = vv.request_id
    where k.status <> 'closed'
    union all
    select 'docs', 2, null, null, n.full_name, null, n.phone, coalesce((select max(d.uploaded_at) from nurse_documents d where d.nurse_id = n.id), n.created_at), n.id::text
    from nurses n where n.docs_status = 'pending' and n.status not in ('banned', 'removed')
    union all
    select case when a.interview_at < now() then 'interview_result' else 'interview' end, 1, null, null, a.full_name, null, a.phone, a.interview_at, a.id::text
    from applicants a where a.stage = 'interview' and (a.interview_at at time zone 'Africa/Cairo')::date <= today
    union all
    -- someone in the chat asked for a person, complained or reported an emergency: one line per conversation, until closed.
    -- Without a phone number nobody can call back, so it waits at the bottom and leaves after a day.
    select 'bot_' || h.kind, case when h.phone is null then 1 when h.kind = 'emergency' then 3 else 2 end, null, null,
           coalesce((select c.full_name from customers c where right(regexp_replace(c.phone, '\D', '', 'g'), 10) = right(regexp_replace(h.phone, '\D', '', 'g'), 10) limit 1),
                    case h.channel when 'whatsapp' then 'عميل من واتساب' else 'عميل من شات الموقع' end),
           h.reason, h.phone, h.since, h.last_id::text
    from (
      select b.session_id, min(b.channel) as channel, max(b.id) as last_id, min(b.created_at) as since,
             (array_agg(b.phone order by b.id desc) filter (where b.phone is not null))[1] as phone,
             (array_agg(b.kind   order by (b.kind = 'emergency') desc, (b.kind = 'complaint') desc, b.id))[1] as kind,
             (array_agg(b.reason order by (b.kind = 'emergency') desc, (b.kind = 'complaint') desc, b.id))[1] as reason
      from bot_handoffs b where b.closed_at is null group by b.session_id
    ) h
    where h.phone is not null or h.since > now() - interval '24 hours'
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.level desc, (i.kind in ('patient_urgent', 'emergency')) desc, (i.level = 2 and i.kind like 'bot\_%') desc, i.since) from items i), '[]'),
    'stages', coalesce((select jsonb_object_agg(key, n) from (select key, count(*) n from stage group by key) x), '{}'),
    'today', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'request_id', v.request_id, 'code', v.code, 'patient', v.patient, 'service', v.service,
        'nurse', v.nurse, 'status', v.status, 'starts_at', v.starts_at) order by v.starts_at)
      from v where (v.starts_at at time zone 'Africa/Cairo')::date = today and v.status <> 'cancelled'), '[]')
  ) into res;
  return res;
end $$;
