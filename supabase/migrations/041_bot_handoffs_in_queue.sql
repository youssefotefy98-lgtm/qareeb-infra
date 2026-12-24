-- People who asked the booking bot for a person appear in the management to-do list with their number and what they wrote,
-- and leave it when someone marks them as called.

alter table bot_handoffs add column if not exists closed_by uuid references profiles(id);
revoke update on bot_handoffs from authenticated;          -- closing goes through the function, which records who did it
grant select on bot_handoffs to authenticated;

-- closes the conversation up to the line management was looking at; anything written after it stays open
create or replace function close_bot_handoff(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Only management'; end if;
  update bot_handoffs set closed_at = now(), closed_by = auth.uid()
  where session_id = (select session_id from bot_handoffs where id = p_id) and id <= p_id and closed_at is null;
end $$;
revoke all on function close_bot_handoff(bigint) from public, anon;
grant execute on function close_bot_handoff(bigint) to authenticated, service_role;

-- same list as 040 plus the bot conversations, first among those waiting so the page never folds them away; "ref" is text now because a conversation has a number, not a uuid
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
           v.request_id, v.code, v.patient as title, concat_ws(' · ', v.nurse, nullif(e.note, '')) as detail, v.nurse_phone as phone, e.at as since, null::text as ref
    from visit_events e join v on v.id = e.visit_id
    where e.type::text in ('emergency', 'nurse_problem', 'nurse_late') and e.at > now() - interval '24 hours'
      and v.status not in ('completed', 'cancelled', 'no_show')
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
    'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.level desc, (i.level = 2 and i.kind like 'bot\_%') desc, i.since) from items i), '[]'),
    'stages', coalesce((select jsonb_object_agg(key, n) from (select key, count(*) n from stage group by key) x), '{}'),
    'today', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'request_id', v.request_id, 'code', v.code, 'patient', v.patient, 'service', v.service,
        'nurse', v.nurse, 'status', v.status, 'starts_at', v.starts_at) order by v.starts_at)
      from v where (v.starts_at at time zone 'Africa/Cairo')::date = today and v.status <> 'cancelled'), '[]')
  ) into res;
  return res;
end $$;

-- shows up on the open page within a second
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'bot_handoffs') then
    execute 'alter publication supabase_realtime add table bot_handoffs';
  end if;
end $$;

-- the rows left by the live checks of the bot on 24 December
update bot_handoffs set closed_at = now() where (phone = '01000000000' or reason like 'تجربة من فريق قريب%') and closed_at is null;
