-- =========================================================
-- The family sees the papers that prove a nurse is licensed: practice licence, syndicate card, qualification.
--   - The qualification becomes one of the papers, and a nurse is not approved without the photos of all three.
--     A nursing assistant has no licence or syndicate card; their qualification is shown when they have one.
--   - What the family opens is a copy that management prepared, with the national ID number and the address covered.
--     The original photos stay private, and the ID card and the criminal record are never shown.
--   - While choosing, a visitor sees which papers were checked. The copies open from the tracking link only, for the
--     person who accepted the request, until the service is finished.
-- =========================================================

create or replace function pg_temp.patch(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare src text := pg_get_functiondef(p_fn);
begin
  if position(p_from in src) = 0 then raise exception '%: anchor not found: %', p_fn, left(p_from, 60); end if;
  execute replace(src, p_from, p_to);
end $$;

alter table nurse_documents
  add column if not exists shown_path  text,          -- the covered copy, in the nurse-shown bucket
  add column if not exists prepared_at timestamptz,   -- management decided: a copy is shown, or (no shown_path) it is not
  add column if not exists prepared_by uuid references profiles(id),
  add column if not exists fix_note    text;          -- what the nurse has to photograph again

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('nurse-shown', 'nurse-shown', false, 6291456, array['image/jpeg']) on conflict (id) do nothing;
drop policy if exists nurse_shown_staff on storage.objects;
create policy nurse_shown_staff on storage.objects for all to authenticated
  using (bucket_id = 'nurse-shown' and public.is_staff()) with check (bucket_id = 'nurse-shown' and public.is_staff());

-- a nurse uploads the photo only; the shown copy is management's
drop policy if exists nurse_docs_w on nurse_documents;
create policy nurse_docs_w on nurse_documents for insert to authenticated
  with check (nurse_id = current_nurse_id() and not verified and file_path like auth.uid()::text || '/%'
              and shown_path is null and prepared_at is null and prepared_by is null and fix_note is null);

create or replace function license_paper(p_kind text) returns boolean language sql immutable set search_path = public as $$
  select p_kind in ('license', 'syndicate_card', 'qualification')
$$;

-- ---------- 1. No approval without them ----------
select pg_temp.patch('submit_my_docs(text,date)', $a$  if n.category <> 'aide' and coalesce(trim(p_license_number), '') = ''$a$,
$a$  if n.category <> 'aide' and not ('license' = any(coalesce(kinds, '{}'))) then raise exception 'ارفع صورة ترخيص مزاولة المهنة'; end if;
  if n.category <> 'aide' and not ('qualification' = any(coalesce(kinds, '{}'))) then raise exception 'ارفع صورة المؤهل الدراسي'; end if;
  if n.category <> 'aide' and coalesce(trim(p_license_number), '') = ''$a$);
select pg_temp.patch('review_nurse_docs(uuid,boolean,text)', $a$  if p_approve and not exists (select 1 from nurse_documents where nurse_id = p_nurse and kind = 'criminal_record')$a$,
$a$  if p_approve and (select category::text from nurses where id = p_nurse) is distinct from 'aide'
     and (select count(distinct kind) from nurse_documents where nurse_id = p_nurse and kind in ('license', 'qualification')) < 2 then
    raise exception 'صورة الترخيص أو المؤهل لسه مش مرفوعة، فمش هينفع توافق على الورق';
  end if;
  if p_approve and not exists (select 1 from nurse_documents where nurse_id = p_nurse and kind = 'criminal_record')$a$);

-- a photo that was sent back stays unchecked
select pg_temp.patch('review_nurse_docs(uuid,boolean,text)', $a$set verified = p_approve where nurse_id = p_nurse;$a$, $a$set verified = p_approve and fix_note is null where nurse_id = p_nurse;$a$);

-- ---------- 2. Management prepares the copy ----------
-- show: the covered copy is ready. hide: not shown. reject: the nurse photographs it again.
-- Returns the copy that is not used any more, for the caller to delete.
create or replace function review_paper(p_doc uuid, p_action text, p_path text default null, p_note text default null) returns text
language plpgsql security definer set search_path = public as $$
declare d nurse_documents; v_ok boolean;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  select * into d from nurse_documents where id = p_doc for update;
  if d.id is null or not license_paper(d.kind) then raise exception 'الورقة دي مش بتظهر للعميل'; end if;
  select docs_status = 'approved' into v_ok from nurses where id = d.nurse_id;
  if p_action = 'show' then
    if coalesce(p_path, '') not like d.id::text || '/%' then raise exception 'مسار مش صحيح'; end if;
    -- a paper uploaded after the approval is checked here
    update nurse_documents set shown_path = p_path, prepared_at = now(), prepared_by = auth.uid(), fix_note = null, verified = verified or v_ok where id = d.id;
  elsif p_action = 'hide' then
    update nurse_documents set shown_path = null, prepared_at = now(), prepared_by = auth.uid() where id = d.id;
  elsif p_action = 'reject' then
    if coalesce(trim(p_note), '') = '' then raise exception 'اكتب السبب عشان يعرف يصلّح إيه'; end if;
    update nurse_documents set shown_path = null, prepared_at = now(), prepared_by = auth.uid(), fix_note = trim(p_note), verified = false where id = d.id;
  else raise exception 'اختيار مش معروف';
  end if;
  return nullif(d.shown_path, coalesce(case when p_action = 'show' then p_path end, ''));
end $$;

select pg_temp.patch('admin_queue()', $a$select 'experience', 1, null, null, n.full_name,$a$,
  $a$select 'papers', 1, null, null, n.full_name, null, n.phone, min(d.uploaded_at), n.id::text
    from nurse_documents d join nurses n on n.id = d.nurse_id
    where license_paper(d.kind) and d.prepared_at is null and n.docs_status = 'approved' and n.status = 'approved' group by n.id
    union all
    select 'experience', 1, null, null, n.full_name,$a$);

-- ---------- 3. What the family sees ----------
select pg_temp.patch('provider_card(uuid)', $a$'visits', (select count(*)$a$,
  $a$'papers', case when n.docs_status = 'approved' then (select coalesce(jsonb_agg(k.kind order by k.i), '[]') from (values (1, 'license'), (2, 'syndicate_card'), (3, 'qualification')) k(i, kind)
                where exists (select 1 from nurse_documents d where d.nurse_id = n.id and d.kind = k.kind and d.verified)) else '[]' end,
    'visits', (select count(*)$a$);

create or replace function papers_to_open(p_request uuid) returns table (id uuid, kind text, path text)
language sql stable security definer set search_path = public as $$
  select d.id, d.kind, d.shown_path
  from requests r cross join lateral provider_seen(r.id) s join nurses n on n.id = (s->>'id')::uuid join nurse_documents d on d.nurse_id = n.id
  where r.id = p_request and r.status <> 'completed' and s->>'state' in ('accepted', 'confirmed') and n.docs_status = 'approved'
    and license_paper(d.kind) and d.verified and d.shown_path is not null
  order by array_position(array['license', 'syndicate_card', 'qualification'], d.kind), d.uploaded_at
$$;
select pg_temp.patch('public_track(uuid)', $a$'provider', provider_seen(r.id),$a$,
  $a$'provider', provider_seen(r.id), 'papers', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind)), '[]') from papers_to_open(r.id) x),$a$);

-- the server asks this before it sends a file
create or replace function paper_file(p_token uuid, p_doc uuid) returns text language sql stable security definer set search_path = public as $$
  select x.path from requests r cross join lateral papers_to_open(r.id) x where r.track_token = p_token and x.id = p_doc
$$;

revoke all on function license_paper(text), papers_to_open(uuid), paper_file(uuid, uuid) from public, anon, authenticated;
grant execute on function paper_file(uuid, uuid) to service_role;
revoke all on function review_paper(uuid, text, text, text) from public, anon;
grant execute on function review_paper(uuid, text, text, text) to authenticated;
