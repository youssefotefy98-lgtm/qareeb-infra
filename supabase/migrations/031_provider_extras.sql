-- Provider app extras: why a request was declined, what the last nurse left for this patient, and earnings visit by visit.

-- 1. Declining takes one tap on a reason. "Not free that day" also takes the day off the nurse's availability,
--    so no more requests arrive for it.
alter table offers add column if not exists decline_reason text
  check (decline_reason in ('day', 'far', 'pay', 'skill', 'other'));

drop function if exists respond_offer(uuid, boolean);
create or replace function respond_offer(p_offer uuid, p_available boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare o offers;
begin
  select * into o from offers where id = p_offer;
  if o.nurse_id is distinct from current_nurse_id() or o.id is null then raise exception 'Not your request'; end if;
  perform apply_offer_reply(p_offer, p_available, null);
  if not p_available and p_reason is not null then
    update offers set decline_reason = p_reason where id = p_offer;
    if p_reason = 'day' then
      delete from availability a using requests r
      where r.id = o.request_id and a.nurse_id = o.nurse_id and a.day = (r.scheduled_at at time zone 'Africa/Cairo')::date;
    end if;
  end if;
end $$;
revoke all on function respond_offer(uuid, boolean, text) from public, anon;
grant execute on function respond_offer(uuid, boolean, text) to authenticated;

-- 2. The last three finished visits of the same patient, for the nurse who holds a coming visit only.
create or replace function my_patient_history(p_visit uuid)
returns table (visit_id uuid, starts_at timestamptz, service text, nurse_name text, vitals jsonb, medications jsonb, notes text,
               condition text, next_todo text, supplies_low text[])
language sql stable security definer set search_path = public as $$
  select old.id, old.starts_at, s.name_ar, n.full_name, sr.vitals, sr.medications, sr.notes,
         h.condition::text, h.next_nurse_todo, h.supplies_low
  from visits mine
  join requests mr on mr.id = mine.request_id
  join requests r on r.patient_id = mr.patient_id
  join visits old on old.request_id = r.id and old.id <> mine.id and old.status = 'completed' and old.starts_at < mine.starts_at
  join services s on s.id = r.service_id
  left join nurses n on n.id = old.nurse_id
  left join lateral (select x.* from shift_reports x where x.visit_id = old.id order by x.recorded_at desc limit 1) sr on true
  left join handovers h on h.visit_id = old.id
  where mine.id = p_visit and mine.nurse_id = current_nurse_id()
    and mine.status not in ('completed', 'cancelled', 'no_show')
    and (sr.id is not null or h.id is not null)
  order by old.starts_at desc limit 3
$$;
revoke all on function my_patient_history(uuid) from public, anon;
grant execute on function my_patient_history(uuid) to authenticated;

-- 3. This cycle, visit by visit. Cash is what the nurse took from the family for the request; it comes off the payout,
--    and shows once per request (on its latest visit) as generate_payouts counts it.
create or replace function my_earnings()
returns table (visit_id uuid, starts_at timestamptz, service text, request_code int, amount numeric, cash numeric)
language sql stable security definer set search_path = public as $$
  with c as (select cycle_start, cycle_end from my_summary()),
  done as (
    select v.id, v.starts_at, s.name_ar, r.code, r.id as rid, coalesce(v.nurse_amount, r.nurse_amount) as amount, v.nurse_id,
           row_number() over (partition by r.id order by v.starts_at desc) as rn
    from c, visits v join requests r on r.id = v.request_id join services s on s.id = r.service_id
    where v.nurse_id = current_nurse_id() and v.status = 'completed'
      and (v.starts_at at time zone 'Africa/Cairo')::date between c.cycle_start and c.cycle_end)
  select d.id, d.starts_at, d.name_ar, d.code, d.amount,
         case when d.rn = 1 then coalesce((select sum(case when pm.kind = 'refund' then -pm.amount else pm.amount end) from payments pm
           where pm.request_id = d.rid and pm.collected_by_nurse = d.nurse_id and pm.status = 'confirmed'), 0) else 0 end
  from done d order by d.starts_at desc
$$;
revoke all on function my_earnings() from public, anon;
grant execute on function my_earnings() to authenticated;
