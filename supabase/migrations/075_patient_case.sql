-- =========================================================
-- 075: the patient's file with each request
--
-- 1. Medical history and past surgeries for every request; mobility, weight and medical reports for 12 and 24-hour shifts;
--    and what the family would like in the provider.
-- 2. The family fills it while booking or from the tracking link, until the request is closed.
-- 3. The nurse sees the health part once the visit is hers, and only what helps her decide before that. Never the ID.
-- 4. A photo of the customer's ID, for the requests chosen in settings.id_photo_for (shifts, none, all).
--    It starts with the 12 and 24-hour shifts, and the owner turns it off or on from the customers page.
--    Nobody reads it from the browser: management opens it through the server, and every opening is written down.
-- =========================================================

create or replace function pg_temp.patch(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare src text := pg_get_functiondef(p_fn);
begin
  if position(p_from in src) = 0 then raise exception '%: anchor not found: %', p_fn, left(p_from, 60); end if;
  execute replace(src, p_from, p_to);
end $$;

insert into settings (key, value) values ('id_photo_for', '"shifts"') on conflict (key) do nothing;

create table if not exists request_case (
  request_id     uuid primary key references requests(id) on delete cascade,
  conditions     text[] not null default '{}'
                 check (conditions <@ array['diabetes', 'pressure', 'heart', 'stroke', 'kidney', 'chest', 'cancer', 'dementia']),
  history        text check (length(history) <= 1000),
  surgeries      boolean,                                    -- null: not answered yet
  surgeries_note text check (length(surgeries_note) <= 500),
  mobility       text check (mobility in ('walks', 'help', 'wheelchair', 'bed')),
  weight_kg      smallint check (weight_kg between 1 and 350),
  wishes         jsonb not null default '{}',                -- {gender, traits[], note}: a missing key means no preference
  report_paths   text[] not null default '{}',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
alter table request_case enable row level security;
revoke all on request_case from public, anon, authenticated;
grant select on request_case to authenticated;
grant all on request_case to service_role;
drop policy if exists staff_read on request_case;
create policy staff_read on request_case for select to authenticated using (is_staff());

-- one ID per customer, so a returning family is not asked again
create table if not exists customer_ids (
  customer_id uuid primary key references customers(id) on delete cascade,
  path        text not null,
  consent_at  timestamptz not null,
  sent_at     timestamptz not null default now(),
  checked_at  timestamptz,
  checked_by  uuid references profiles(id) on delete set null
);
alter table customer_ids enable row level security;
revoke all on customer_ids from public, anon, authenticated;
grant all on customer_ids to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('case-files', 'case-files', false, 6291456, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']),
  ('customer-ids', 'customer-ids', false, 6291456, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'])
on conflict (id) do nothing;

-- ---------- Helpers, used inside the functions below only ----------
create or replace function id_wanted(p_request uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case coalesce((select value #>> '{}' from settings where key = 'id_photo_for'), 'shifts')
    when 'all' then true when 'none' then false
    else exists (select 1 from requests r join services s on s.id = r.service_id where r.id = p_request and s.kind in ('shift_12', 'shift_24')) end
$$;

-- This request's file, or the last one written for the same patient: a renewed package keeps its details.
-- The family's link never uses this, so a new booking with someone's phone number does not open an old file.
create or replace function case_of(p_request uuid) returns request_case
language sql stable security definer set search_path = public as $$
  select c.* from requests r join requests x on x.patient_id = r.patient_id join request_case c on c.request_id = x.id
  where r.id = p_request and x.created_at <= r.created_at
  order by (x.id = r.id) desc, x.created_at desc limit 1
$$;
revoke all on function id_wanted(uuid), case_of(uuid) from public, anon, authenticated;

-- ---------- The family ----------
create or replace function public_case(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'open', r.status not in ('completed', 'cancelled'),
    'shift', s.kind in ('shift_12', 'shift_24'),
    'conditions', coalesce(to_jsonb(c.conditions), '[]'), 'history', c.history, 'surgeries', c.surgeries, 'surgeries_note', c.surgeries_note,
    'mobility', c.mobility, 'weight_kg', c.weight_kg, 'wishes', coalesce(c.wishes, '{}'), 'reports', coalesce(cardinality(c.report_paths), 0),
    'id_wanted', id_wanted(r.id),
    'id_state', case when i.checked_at is not null then 'checked' when i.customer_id is not null then 'sent' else 'missing' end)
  from requests r join services s on s.id = r.service_id
  left join request_case c on c.request_id = r.id
  left join customer_ids i on i.customer_id = r.customer_id
  where r.track_token = p_token
$$;

-- Only the keys that are sent change; the rest stays as it was.
create or replace function public_case_save(p_token uuid, p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare r requests; w jsonb; v_wishes jsonb := '{}'; v_weight numeric;
begin
  select * into r from requests where track_token = p_token;
  if r.id is null then raise exception 'اللينك مش صحيح'; end if;
  if r.status in ('completed', 'cancelled') then raise exception 'الطلب ده اتقفل، ومش بيتعدّل'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then raise exception 'بيانات ناقصة'; end if;
  perform limit_public_form('case', 40, 120);

  if nullif(p_data ->> 'weight_kg', '') is not null then
    begin v_weight := (p_data ->> 'weight_kg')::numeric; exception when others then v_weight := 0; end;
    if v_weight not between 1 and 350 then raise exception 'اكتب الوزن بالكيلو، زي 75'; end if;
  end if;
  w := p_data -> 'wishes';
  if jsonb_typeof(w) = 'object' then
    if w ->> 'gender' in ('male', 'female') then v_wishes := jsonb_build_object('gender', w ->> 'gender'); end if;
    if jsonb_typeof(w -> 'traits') = 'array' then
      v_wishes := v_wishes || coalesce((select jsonb_build_object('traits', jsonb_agg(distinct x)) from jsonb_array_elements_text(w -> 'traits') x
        where x in ('experienced', 'elderly', 'patient', 'calm', 'talkative', 'lifting', 'non_smoker', 'english') having count(*) > 0), '{}');
    end if;
    if nullif(trim(w ->> 'note'), '') is not null then v_wishes := v_wishes || jsonb_build_object('note', left(trim(w ->> 'note'), 300)); end if;
  end if;

  insert into request_case (request_id) values (r.id) on conflict do nothing;
  update request_case set
    conditions = case when jsonb_typeof(p_data -> 'conditions') = 'array' then coalesce((select array_agg(distinct x)
        from jsonb_array_elements_text(p_data -> 'conditions') x
        where x in ('diabetes', 'pressure', 'heart', 'stroke', 'kidney', 'chest', 'cancer', 'dementia')), '{}') else conditions end,
    history = case when p_data ? 'history' then nullif(left(trim(p_data ->> 'history'), 1000), '') else history end,
    surgeries = case when p_data ->> 'surgeries' in ('true', 'false') then (p_data ->> 'surgeries')::boolean else surgeries end,
    surgeries_note = case when p_data ->> 'surgeries' = 'false' then null
        when p_data ? 'surgeries_note' then nullif(left(trim(p_data ->> 'surgeries_note'), 500), '') else surgeries_note end,
    mobility = case when p_data ->> 'mobility' in ('walks', 'help', 'wheelchair', 'bed') then p_data ->> 'mobility' else mobility end,
    weight_kg = case when p_data ? 'weight_kg' then round(v_weight)::smallint else weight_kg end,
    wishes = case when jsonb_typeof(w) = 'object' then v_wishes else wishes end,
    updated_at = now()
  where request_id = r.id;
end $$;
revoke all on function public_case(uuid), public_case_save(uuid, jsonb) from public;
grant execute on function public_case(uuid), public_case_save(uuid, jsonb) to anon, authenticated, service_role;

-- Called by our server after it stored the file. Returns the file it replaces, for the server to remove.
create or replace function case_add_file(p_token uuid, p_kind text, p_path text, p_consent boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare r requests; i customer_ids;
begin
  select * into r from requests where track_token = p_token;
  if r.id is null then raise exception 'اللينك مش صحيح'; end if;
  if r.status in ('completed', 'cancelled') then raise exception 'الطلب ده اتقفل، ومش بيتعدّل'; end if;
  if coalesce(p_path, '') = '' then raise exception 'الملف ناقص'; end if;
  if p_kind = 'report' then
    insert into request_case (request_id) values (r.id) on conflict do nothing;
    update request_case set report_paths = report_paths || p_path, updated_at = now() where request_id = r.id and cardinality(report_paths) < 5;
    if not found then raise exception 'وصلنا 5 ملفات، وده الحد الأقصى. لو فيه حاجة تانية ابعتها على واتساب'; end if;
    return null;
  elsif p_kind = 'id' then
    if not id_wanted(r.id) then raise exception 'مش محتاجين صورة البطاقة للطلب ده'; end if;
    if p_consent is not true then raise exception 'محتاجين موافقتك على حفظ صورة البطاقة'; end if;
    select * into i from customer_ids where customer_id = r.customer_id for update;
    if i.checked_at is not null then raise exception 'البطاقة اتراجعت خلاص، مش محتاجين صورة تانية'; end if;
    insert into customer_ids (customer_id, path, consent_at) values (r.customer_id, p_path, now())
      on conflict (customer_id) do update set path = excluded.path, consent_at = excluded.consent_at, sent_at = now();
    return i.path;
  end if;
  raise exception 'نوع الملف مش معروف';
end $$;
revoke all on function case_add_file(uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function case_add_file(uuid, text, text, boolean) to service_role;

-- ---------- The nurse ----------
-- the visit in hand: the whole health file, and nothing after it ends
create or replace function my_case(p_visit uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('conditions', c.conditions, 'history', c.history, 'surgeries', c.surgeries, 'surgeries_note', c.surgeries_note,
                            'mobility', c.mobility, 'weight_kg', c.weight_kg, 'report_paths', c.report_paths)
  from visits v cross join lateral case_of(v.request_id) c
  where v.id = p_visit and v.nurse_id = current_nurse_id() and v.status not in ('completed', 'cancelled', 'no_show') and c.request_id is not null
$$;
-- a request she is asked about: what tells her whether she can do it
create or replace function my_offer_case(p_offer uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('conditions', c.conditions, 'mobility', c.mobility, 'weight_kg', c.weight_kg)
  from offers o cross join lateral case_of(o.request_id) c
  where o.id = p_offer and o.nurse_id = current_nurse_id() and c.request_id is not null
    and (o.status = 'accepted' or (o.status = 'sent' and (o.expires_at is null or o.expires_at > now())))
$$;
create or replace function can_read_case_file(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select is_staff() or exists (
    select 1 from visits v cross join lateral case_of(v.request_id) c
    where v.nurse_id = current_nurse_id() and v.status not in ('completed', 'cancelled', 'no_show') and p_name = any(c.report_paths))
$$;
revoke all on function my_case(uuid), my_offer_case(uuid), can_read_case_file(text) from public, anon;
grant execute on function my_case(uuid), my_offer_case(uuid), can_read_case_file(text) to authenticated;

drop policy if exists case_files_read on storage.objects;
create policy case_files_read on storage.objects for select to authenticated
  using (bucket_id = 'case-files' and public.can_read_case_file(name));

-- ---------- Management ----------
create or replace function admin_case(p_request uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c request_case; i customer_ids;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  c := case_of(p_request);
  select x.* into i from customer_ids x join requests r on r.customer_id = x.customer_id where r.id = p_request;
  return jsonb_build_object(
    'filled', c.request_id is not null,
    'from_code', (select code from requests where id = c.request_id and id <> p_request),
    'shift', (select s.kind in ('shift_12', 'shift_24') from requests r join services s on s.id = r.service_id where r.id = p_request),
    'conditions', coalesce(to_jsonb(c.conditions), '[]'), 'history', c.history, 'surgeries', c.surgeries, 'surgeries_note', c.surgeries_note,
    'mobility', c.mobility, 'weight_kg', c.weight_kg, 'wishes', coalesce(c.wishes, '{}'), 'report_paths', coalesce(to_jsonb(c.report_paths), '[]'),
    'id_wanted', id_wanted(p_request),
    'id_state', case when i.checked_at is not null then 'checked' when i.customer_id is not null then 'sent' else 'missing' end,
    'id_checked_by', (select full_name from profiles where id = i.checked_by), 'id_checked_at', i.checked_at);
end $$;

-- open: returns the file to our server, which makes a short link. check: it matches the customer.
-- remove: not clear, or no longer needed; returns the file for the server to delete, and the family is asked again if it is still wanted.
create or replace function admin_customer_id(p_request uuid, p_action text) returns text
language plpgsql security definer set search_path = public as $$
declare i customer_ids; v_code int;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  if p_action is null or p_action not in ('open', 'check', 'remove') then raise exception 'اختيار مش صحيح'; end if;
  select r.code into v_code from requests r where r.id = p_request;
  select x.* into i from customer_ids x join requests r on r.customer_id = x.customer_id where r.id = p_request for update of x;
  if i.customer_id is null then raise exception 'مفيش صورة بطاقة للعميل ده'; end if;
  if p_action = 'check' then update customer_ids set checked_at = now(), checked_by = auth.uid() where customer_id = i.customer_id;
  elsif p_action = 'remove' then delete from customer_ids where customer_id = i.customer_id; end if;
  insert into activity_log (actor_id, actor_name, kind, action, target, details)
  values (auth.uid(), (select full_name from profiles where id = auth.uid()), 'action', 'customer_id.' || p_action, p_request::text, jsonb_build_object('code', v_code));
  return i.path;
end $$;
revoke all on function admin_case(uuid), admin_customer_id(uuid, text) from public, anon;
grant execute on function admin_case(uuid), admin_customer_id(uuid, text) to authenticated;

-- the owner's switch: long shifts, or nobody. Turning it off keeps the photos already sent.
create or replace function id_photo_mode() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Only management'; end if;
  return jsonb_build_object('on', coalesce((select value #>> '{}' from settings where key = 'id_photo_for'), 'shifts') <> 'none', 'is_owner', is_owner());
end $$;
create or replace function set_id_photo_mode(p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'تشغيل طلب صورة البطاقة وإيقافه للمدير بس'; end if;
  if p_on is null then raise exception 'اختيار مش صحيح'; end if;
  insert into settings (key, value) values ('id_photo_for', to_jsonb(case when p_on then 'shifts' else 'none' end))
    on conflict (key) do update set value = excluded.value;
end $$;
revoke all on function id_photo_mode(), set_id_photo_mode(boolean) from public, anon;
grant execute on function id_photo_mode(), set_id_photo_mode(boolean) to authenticated;

-- deleting a request for good takes its files too
select pg_temp.patch('delete_request(uuid,boolean)', $a$    'payment-receipts', coalesce($a$,
$b$    'case-files', coalesce((select to_jsonb(report_paths) from request_case where request_id = r.id), '[]'),
    'payment-receipts', coalesce($b$);
select pg_temp.patch('delete_request(uuid,boolean)', $a$    delete from customers where id = r.customer_id;$a$,
$b$    files := files || jsonb_build_object('customer-ids', coalesce((select jsonb_agg(path) from customer_ids where customer_id = r.customer_id), '[]'));
    delete from customers where id = r.customer_id;$b$);
