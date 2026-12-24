-- The owner can delete a request for good: test bookings, or a customer who asked for it to be removed.
-- Cancelling stays the normal way to stop a real request: it tells the nurse and the customer and works out the refund.

-- What stands in the way, and what will go. "blocked" is the sentence shown instead of the delete button.
create or replace function request_delete_check(p_request uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r requests; v_nurse text; v_block text;
begin
  if not is_owner() then raise exception 'الحذف النهائي للمدير بس'; end if;
  select * into r from requests where id = p_request;
  if r.id is null then raise exception 'الطلب ده اتمسح خلاص'; end if;
  -- a nurse who said yes would still turn up at the door
  select n.full_name into v_nurse from offers o join nurses n on n.id = o.nurse_id
    where o.request_id = r.id and o.status in ('accepted', 'confirmed') and r.status not in ('completed', 'cancelled') limit 1;
  if v_nurse is null then
    select n.full_name into v_nurse from visits v join nurses n on n.id = v.nurse_id
      where v.request_id = r.id and v.status not in ('completed', 'cancelled', 'no_show') limit 1;
  end if;
  if v_nurse is not null then
    v_block := v_nurse || ' واخد الطلب ده. الغي الطلب الأول عشان يعرف، وبعدها تقدر تمسحه.';
  elsif exists (select 1 from visits v join payouts p on p.nurse_id = v.nurse_id and p.status = 'paid'
                  and (v.starts_at at time zone 'Africa/Cairo')::date between p.period_start and p.period_end
                where v.request_id = r.id and v.status = 'completed') then
    v_block := 'الممرض قبض فلوس الطلب ده خلاص، فمسحه هيلخبط الحسابات.';
  elsif exists (select 1 from commissions c where c.request_id = r.id and c.settled) then
    v_block := 'عمولة الشريك على الطلب ده اتدفعت خلاص، فمسحه هيلخبط الحسابات.';
  end if;
  return jsonb_build_object('blocked', v_block, 'code', r.code, 'status', r.status,
    'paid', coalesce(r.paid_amount, 0),
    'visits_done', (select count(*) from visits v where v.request_id = r.id and v.status = 'completed'),
    'customer', (select full_name from customers c where c.id = r.customer_id),
    'other_requests', (select count(*) from requests x where x.customer_id = r.customer_id and x.id <> r.id));
end $$;

-- Deletes the request with everything that hangs on it, and the customer's file too when asked and nothing else uses it.
-- Every deleted row is written to the activity log by the audit triggers. Returns the photos and receipts to remove from storage.
create or replace function delete_request(p_request uuid, p_with_customer boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare chk jsonb; r requests; vs uuid[]; files jsonb; cycles jsonb; c record; v_customer boolean := false;
begin
  if not is_owner() then raise exception 'الحذف النهائي للمدير بس'; end if;
  select * into r from requests where id = p_request for update;
  chk := request_delete_check(p_request);
  if chk ->> 'blocked' is not null then raise exception '%', chk ->> 'blocked'; end if;

  select coalesce(array_agg(id), '{}') into vs from visits where request_id = r.id;
  files := jsonb_build_object(
    'visit-photos', coalesce((select jsonb_agg(distinct x) from (
        select photo_path as x from visit_events where (request_id = r.id or visit_id = any(vs)) and photo_path is not null
        union all select unnest(photo_paths) from shift_reports where visit_id = any(vs)) f), '[]'),
    'payment-receipts', coalesce((select jsonb_agg(receipt_path) from payments where request_id = r.id and receipt_path is not null), '[]'));
  -- nurse accounts not paid yet that counted these visits
  select coalesce(jsonb_agg(distinct jsonb_build_object('id', p.id, 'nurse', p.nurse_id, 'from', p.period_start, 'to', p.period_end)), '[]') into cycles
    from visits v join payouts p on p.nurse_id = v.nurse_id and p.status = 'open'
      and (v.starts_at at time zone 'Africa/Cairo')::date between p.period_start and p.period_end
    where v.request_id = r.id and v.status = 'completed';

  delete from points_ledger where visit_id = any(vs);
  delete from violations where visit_id = any(vs);
  delete from complaints where visit_id = any(vs);
  delete from commissions where request_id = r.id;
  delete from invoices where request_id = r.id;
  delete from requests where id = r.id;
  if r.promo_code is not null then update promo_codes set used_count = greatest(used_count - 1, 0) where code = r.promo_code; end if;

  for c in select * from jsonb_to_recordset(cycles) as x(id uuid, nurse uuid, "from" date, "to" date) loop
    if exists (select 1 from visits v where v.nurse_id = c.nurse and v.status = 'completed'
                 and (v.starts_at at time zone 'Africa/Cairo')::date between c."from" and c."to") then
      perform generate_payouts(c."from");
    else
      delete from payouts where id = c.id and status = 'open' and bonuses = 0;
    end if;
  end loop;

  if p_with_customer and not exists (select 1 from requests where customer_id = r.customer_id)
     and not exists (select 1 from complaints where customer_id = r.customer_id) then
    delete from customers where id = r.customer_id;           -- patients go with it
    v_customer := true;
  end if;
  return jsonb_build_object('code', r.code, 'customer_deleted', v_customer, 'files', files);
end $$;

revoke all on function request_delete_check(uuid), delete_request(uuid, boolean) from public, anon;
grant execute on function request_delete_check(uuid), delete_request(uuid, boolean) to authenticated, service_role;
