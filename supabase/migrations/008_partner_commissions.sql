-- =========================================================
-- 008: partner commissions, end to end (owner request, 20 Dec 2026)
--
-- Already in place: each request that comes through a partner snapshots
-- partner_amount = price after discount x partner's commission_rate, taken
-- from the company's share (never the nurse's).
--
-- Added here:
-- 1) Attribution: a customer a partner brought in keeps crediting that partner
--    for N days (settings.partner_attribution_days, default 90), even when they
--    book again directly. Set it to 0 to credit only bookings made with the code.
-- 2) The commission becomes owed when the visit is completed (not at booking),
--    and is dropped if the request is cancelled before it was settled.
-- 3) complete_visit(): the nurse (own visit) or management closes a visit;
--    the request completes when none of its visits is still open.
-- 4) Settlement: management settles a partner up to a date in one step;
--    partner_settlements keeps the history of what was paid and when.
-- 5) partner_commission_summary: per partner, owed now / paid / this month.
-- =========================================================

insert into settings (key, value) values ('partner_attribution_days', '90')
on conflict (key) do nothing;

-- 1) Attribution (runs before the price trigger: triggers fire by name)
create or replace function attribute_partner() returns trigger language plpgsql as $$
declare c customers; days int;
begin
  if new.partner_id is null then
    select * into c from customers where id = new.customer_id;
    days := coalesce((select (value #>> '{}')::int from settings where key = 'partner_attribution_days'), 0);
    if c.partner_id is not null and days > 0 and c.created_at >= now() - make_interval(days => days)
       and exists (select 1 from partners p where p.id = c.partner_id and p.active) then
      new.partner_id := c.partner_id;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists requests_attribute_partner on requests;
create trigger requests_attribute_partner before insert on requests
  for each row execute function attribute_partner();

-- 2) Commission owed on completion, removed on cancellation
alter table commissions add column if not exists settlement_id uuid;

create or replace function sync_commission() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'completed' and old.status is distinct from 'completed'
     and new.partner_id is not null and coalesce(new.partner_amount, 0) > 0 then
    insert into commissions (partner_id, request_id, amount)
    values (new.partner_id, new.id, new.partner_amount)
    on conflict (request_id) do nothing;
  elsif new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    delete from commissions where request_id = new.id and not settled;
  end if;
  return new;
end $$;
drop trigger if exists requests_commission on requests;
create trigger requests_commission after update of status on requests
  for each row execute function sync_commission();

-- 3) Close a visit
create or replace function complete_visit(p_visit uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v visits;
begin
  select * into v from visits where id = p_visit for update;
  if v.id is null then raise exception 'Visit not found'; end if;
  if not (is_staff() or v.nurse_id = current_nurse_id()) then
    raise exception 'Only the assigned nurse or management can close this visit';
  end if;
  if v.status not in ('started', 'handed_over') and not is_staff() then
    raise exception 'الزيارة لازم تكون بدأت قبل ما تتقفل';
  end if;
  update visits set status = 'completed' where id = p_visit;
  insert into visit_events (visit_id, request_id, type, actor_id) values (p_visit, v.request_id, 'completed', auth.uid());
  if not exists (select 1 from visits where request_id = v.request_id and status not in ('completed', 'cancelled', 'no_show')) then
    update requests set status = 'completed' where id = v.request_id and status <> 'completed';
  end if;
end $$;
revoke all on function complete_visit(uuid) from public, anon;
grant execute on function complete_visit(uuid) to authenticated, service_role;

-- 4) Settlement
create table if not exists partner_settlements (
  id          uuid primary key default gen_random_uuid(),
  partner_id  uuid not null references partners(id),
  up_to       date not null,
  amount      numeric(10,2) not null,
  items       int not null,
  method      text,                         -- cash, instapay, transfer
  note        text,
  paid_by     uuid references profiles(id),
  paid_at     timestamptz not null default now()
);
alter table partner_settlements enable row level security;
drop policy if exists staff_all on partner_settlements;
create policy staff_all on partner_settlements for all to authenticated using (is_staff()) with check (is_staff());
drop policy if exists partner_own_settlements on partner_settlements;
create policy partner_own_settlements on partner_settlements for select to authenticated using (partner_id = current_partner_id());
grant select, insert, update, delete on partner_settlements to authenticated, service_role;
revoke all on partner_settlements from anon;

alter table commissions drop constraint if exists commissions_settlement_fk;
alter table commissions add constraint commissions_settlement_fk foreign key (settlement_id) references partner_settlements(id);

create or replace function settle_partner(p_partner uuid, p_up_to date default current_date, p_method text default null, p_note text default null)
returns partner_settlements language plpgsql security definer set search_path = public as $$
declare s partner_settlements; total numeric; n int;
begin
  if not is_staff() then raise exception 'Only management can settle commissions'; end if;
  select coalesce(sum(amount), 0), count(*) into total, n
  from commissions
  where partner_id = p_partner and not settled and (created_at at time zone 'Africa/Cairo')::date <= p_up_to;
  if n = 0 then raise exception 'مفيش عمولات مستحقة للشريك ده لحد التاريخ ده'; end if;
  insert into partner_settlements (partner_id, up_to, amount, items, method, note, paid_by)
  values (p_partner, p_up_to, total, n, p_method, p_note, auth.uid())
  returning * into s;
  update commissions set settled = true, settlement_id = s.id
  where partner_id = p_partner and not settled and (created_at at time zone 'Africa/Cairo')::date <= p_up_to;
  return s;
end $$;
revoke all on function settle_partner(uuid, date, text, text) from public, anon;
grant execute on function settle_partner(uuid, date, text, text) to authenticated, service_role;

-- 5) Summary for the admin finance and partners pages (respects RLS)
create or replace view partner_commission_summary with (security_invoker = true) as
select
  p.id as partner_id, p.name, p.kind, p.code, p.commission_rate, p.active,
  coalesce(sum(c.amount) filter (where not c.settled), 0)                    as owed,
  count(c.id)         filter (where not c.settled)                           as owed_requests,
  coalesce(sum(c.amount) filter (where c.settled), 0)                        as paid,
  coalesce(sum(c.amount) filter (where date_trunc('month', c.created_at at time zone 'Africa/Cairo')
                                       = date_trunc('month', now() at time zone 'Africa/Cairo')), 0) as this_month,
  (select count(*) from requests r where r.partner_id = p.id)                as total_requests,
  (select count(*) from requests r where r.partner_id = p.id and r.status = 'completed') as completed_requests,
  (select max(paid_at) from partner_settlements s where s.partner_id = p.id) as last_paid_at
from partners p
left join commissions c on c.partner_id = p.id
group by p.id;
grant select on partner_commission_summary to authenticated, service_role;
revoke all on partner_commission_summary from anon;
