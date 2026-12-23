-- 015: nurse paperwork review, emergency button, terms consent, support contact, daily summary
-- Why: no nurse takes a request before management checks her licence; a nurse in trouble at a patient's
-- home reaches management in one tap; every website booking records that the customer accepted the terms.

-- ---------- Nurse paperwork ----------
alter table nurses add column if not exists docs_status text not null default 'missing'
  check (docs_status in ('missing', 'pending', 'approved', 'rejected'));
alter table nurses add column if not exists docs_note text;
alter table nurses add column if not exists license_number text;
alter table nurses add column if not exists license_expires_on date;
alter table nurses add column if not exists docs_reviewed_at timestamptz;
alter table nurses add column if not exists docs_reviewed_by uuid references profiles(id);

insert into settings (key, value) values ('require_verified_docs', 'true') on conflict (key) do nothing;

-- Nurses may replace their own uploads while waiting for review
drop policy if exists nurse_docs_d on nurse_documents;
create policy nurse_docs_d on nurse_documents for delete to authenticated
  using (nurse_id = current_nurse_id() and not verified);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('nurse-docs', 'nurse-docs', false, 8388608, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'])
on conflict (id) do nothing;

drop policy if exists nurse_docs_upload on storage.objects;
create policy nurse_docs_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'nurse-docs' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists nurse_docs_read on storage.objects;
create policy nurse_docs_read on storage.objects for select to authenticated
  using (bucket_id = 'nurse-docs' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_staff()));
drop policy if exists nurse_docs_remove on storage.objects;
create policy nurse_docs_remove on storage.objects for delete to authenticated
  using (bucket_id = 'nurse-docs' and (storage.foldername(name))[1] = auth.uid()::text);

-- The nurse says "my papers are uploaded" → waiting for review
create or replace function submit_my_docs(p_license_number text, p_license_expires_on date)
returns void language plpgsql security definer set search_path = public as $$
declare nid uuid := current_nurse_id(); kinds text[];
begin
  if nid is null then raise exception 'الحساب ده مش حساب ممرض'; end if;
  select array_agg(distinct kind) into kinds from nurse_documents where nurse_id = nid;
  if not (coalesce(kinds, '{}') @> array['syndicate_card', 'national_id']) then
    raise exception 'ارفع صورة كارنيه النقابة والبطاقة الأول';
  end if;
  if coalesce(trim(p_license_number), '') = '' then raise exception 'اكتب رقم ترخيص مزاولة المهنة'; end if;
  if p_license_expires_on is not null and p_license_expires_on < current_date then raise exception 'الترخيص ده منتهي'; end if;
  update nurses set license_number = trim(p_license_number), license_expires_on = p_license_expires_on,
                    docs_status = 'pending', docs_note = null
  where id = nid and docs_status <> 'approved';
end $$;

-- Management approves or rejects (approving is allowed after checking the papers in person, without uploads)
create or replace function review_nurse_docs(p_nurse uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Only management'; end if;
  if not p_approve and coalesce(trim(p_note), '') = '' then raise exception 'اكتب سبب الرفض عشان الممرض يعرف يصلّح إيه'; end if;
  update nurses set docs_status = case when p_approve then 'approved' else 'rejected' end,
                    docs_note = nullif(trim(p_note), ''), docs_reviewed_at = now(), docs_reviewed_by = auth.uid()
  where id = p_nurse;
  update nurse_documents set verified = p_approve where nurse_id = p_nurse;
end $$;

-- No request goes to a nurse whose papers were not approved
create or replace function send_offer(p_request uuid, p_nurse uuid, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare oid uuid;
begin
  if not is_staff() then raise exception 'Only management can send requests to nurses'; end if;
  if coalesce((select value #>> '{}' from settings where key = 'require_verified_docs'), 'true') = 'true'
     and coalesce((select docs_status from nurses where id = p_nurse), 'missing') <> 'approved' then
    raise exception 'ورق الممرض ده لسه متراجعش. راجعه من صفحة الممرضين الأول';
  end if;
  update offers set status = 'withdrawn' where request_id = p_request and status = 'sent';
  insert into offers (request_id, nurse_id, sent_by, expires_at)
    values (p_request, p_nurse, auth.uid(), now() + make_interval(mins => setting_int('offer_expire_after_minutes', 60)))
    returning id into oid;
  update requests set status = 'offered', admin_note = coalesce(p_note, admin_note) where id = p_request;
  insert into visit_events (request_id, type, actor_id, note) values (p_request, 'offer_sent', auth.uid(), p_note);
  return oid;
end $$;

-- ---------- Emergency button ----------
alter type visit_event_type add value if not exists 'emergency';

create or replace function report_emergency(p_visit uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v visits;
begin
  select * into v from visits where id = p_visit;
  if v.id is null or (v.nurse_id is distinct from current_nurse_id() and not is_staff()) then
    raise exception 'الزيارة دي مش بتاعتك';
  end if;
  insert into visit_events (visit_id, request_id, type, actor_id, note)
  values (v.id, v.request_id, 'emergency', auth.uid(), coalesce(nullif(trim(p_note), ''), 'طوارئ من غير تفاصيل'));
end $$;

-- ---------- Terms consent on website bookings ----------
alter table requests add column if not exists terms_accepted_at timestamptz;
drop function if exists public_book(text, text, text, smallint, text, text, smallint, smallint, timestamptz, boolean, text, text, text, text, text);
create or replace function public_book(
  p_customer_name text, p_phone text,
  p_patient_name text, p_age smallint, p_gender text, p_address text, p_zone smallint,
  p_service smallint, p_scheduled_at timestamptz, p_urgent boolean default false,
  p_diagnosis text default null, p_allergies text default null, p_note text default null,
  p_promo text default null, p_partner_code text default null,
  p_accept_terms boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  c customers; pid uuid; pt partners; r requests; open_count int;
begin
  if not coalesce(p_accept_terms, false) then raise exception 'لازم توافق على الشروط وسياسة الخصوصية'; end if;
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

  insert into requests (customer_id, patient_id, service_id, source, partner_id, scheduled_at, urgent, promo_code, customer_note, terms_accepted_at)
  values (c.id, pid, p_service, (case when pt.id is null then 'website' else 'partner' end)::request_source, pt.id, p_scheduled_at,
          coalesce(p_urgent, false), nullif(trim(p_promo), ''), nullif(trim(p_note), ''), now())
  returning * into r;

  return jsonb_build_object('code', r.code, 'token', r.track_token, 'total', r.total, 'discount', r.discount_amount);
end $$;
revoke all on function public_book(text, text, text, smallint, text, text, smallint, smallint, timestamptz, boolean, text, text, text, text, text, boolean) from public;
grant execute on function public_book(text, text, text, smallint, text, text, smallint, smallint, timestamptz, boolean, text, text, text, text, text, boolean) to anon, authenticated;

-- ---------- Support contact shown on the website (set from the admin pricing page) ----------
insert into settings (key, value) values ('support_whatsapp', '""') on conflict (key) do nothing;
create or replace function public_contact() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('whatsapp', nullif((select value #>> '{}' from settings where key = 'support_whatsapp'), ''))
$$;
revoke all on function public_contact() from public;
grant execute on function public_contact() to anon, authenticated;

-- ---------- Daily summary to management on WhatsApp (21:00 Cairo) ----------
create or replace function send_daily_summary() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_url    text := (select value #>> '{}' from settings where key = 'n8n_event_url');
  v_secret text := (select value #>> '{}' from settings where key = 'n8n_webhook_secret');
  today date := (now() at time zone 'Africa/Cairo')::date; m date := date_trunc('month', today)::date;
  payload jsonb;
begin
  if v_url is null or v_url = '' then return; end if;
  payload := jsonb_build_object(
    'event', 'daily_summary', 'day', to_char(today, 'YYYY-MM-DD'),
    'new_requests',   (select count(*) from requests where (created_at at time zone 'Africa/Cairo')::date = today),
    'completed',      (select count(*) from requests where status = 'completed' and (scheduled_at at time zone 'Africa/Cairo')::date = today),
    'cancelled',      (select count(*) from requests where status = 'cancelled' and (created_at at time zone 'Africa/Cairo')::date = today),
    'revenue',        (select coalesce(sum(total), 0) from requests where status = 'completed' and (scheduled_at at time zone 'Africa/Cairo')::date = today),
    'company',        (select coalesce(sum(company_amount), 0) from requests where status = 'completed' and (scheduled_at at time zone 'Africa/Cairo')::date = today),
    'month_completed',(select count(*) from requests where status = 'completed' and scheduled_at >= m),
    'month_company',  (select coalesce(sum(company_amount), 0) from requests where status = 'completed' and scheduled_at >= m),
    'need_action',    (select count(*) from requests where status in ('new', 'nurse_accepted', 'offered')),
    'tomorrow_visits',(select count(*) from visits where (starts_at at time zone 'Africa/Cairo')::date = today + 1 and status <> 'cancelled'),
    'unpaid',         (select coalesce(sum(amount - paid_amount), 0) from invoices where paid_amount < amount),
    'open_complaints',(select count(*) from complaints where status <> 'closed'),
    'low_ratings',    (select count(*) from ratings where stars <= 2 and (created_at at time zone 'Africa/Cairo')::date = today),
    'docs_pending',   (select count(*) from nurses where docs_status = 'pending'),
    'nurses_tomorrow',(select count(*) from availability where day = today + 1 and (quick or shift_12 or shift_24)));
  perform net.http_post(url := v_url, body := payload,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-qareeb-secret', coalesce(v_secret, '')),
    timeout_milliseconds := 5000);
end $$;
revoke all on function send_daily_summary() from public, anon, authenticated;
select cron.unschedule('qareeb-daily-summary') where exists (select 1 from cron.job where jobname = 'qareeb-daily-summary');
select cron.schedule('qareeb-daily-summary', '0 19 * * *', 'select public.send_daily_summary();');

grant execute on function submit_my_docs(text, date), review_nurse_docs(uuid, boolean, text), report_emergency(uuid, text) to authenticated;
revoke all on function submit_my_docs(text, date), review_nurse_docs(uuid, boolean, text), report_emergency(uuid, text) from anon;
