-- Security pass: closes the ways a visitor, a nurse or a management member could do more than their screens allow.
-- Nothing here changes what the screens do.

-- ---------------------------------------------------------------------
-- 1. A stopped account stops at once, not when its one-hour sign-in ticket runs out
-- ---------------------------------------------------------------------
create or replace function account_stopped() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from auth.users where id = auth.uid() and banned_until > now())
$$;
revoke all on function account_stopped() from public, anon, authenticated;

create or replace function current_role_name() returns user_role
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid() and not account_stopped()
$$;
create or replace function is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role in ('admin', 'ops') from profiles where id = auth.uid()) and not account_stopped(), false)
$$;
create or replace function is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_owner from profiles where id = auth.uid()) and not account_stopped(), false)
$$;
-- a banned or removed nurse no longer reads patients' names and addresses
create or replace function current_nurse_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from nurses where profile_id = auth.uid() and status not in ('banned', 'removed') and not account_stopped()
$$;

-- ---------------------------------------------------------------------
-- 2. Management members cannot make themselves the owner
-- ---------------------------------------------------------------------
-- accounts are created and changed by the server only (the owner's team page), so the browser only reads them
drop policy if exists staff_all on profiles;
drop policy if exists profiles_staff_read on profiles;
create policy profiles_staff_read on profiles for select to authenticated using (is_staff());
revoke insert, update, delete on profiles from authenticated;

-- ---------------------------------------------------------------------
-- 3. Final deletes go through delete_request (owner only). Direct deletes stay only where a screen uses them
-- ---------------------------------------------------------------------
revoke delete, truncate on all tables in schema public from authenticated;
grant delete on availability, nurse_documents, push_subscriptions, marketing_spend to authenticated;

-- ---------------------------------------------------------------------
-- 4. The n8n address and secret: whoever changed the address would receive every patient's data
-- ---------------------------------------------------------------------
drop policy if exists staff_all on settings;
create policy staff_all on settings for all to authenticated
  using (is_staff() and key not like 'n8n%') with check (is_staff() and key not like 'n8n%');

-- ---------------------------------------------------------------------
-- 5. Nurses: papers and reports only through the checked paths
-- ---------------------------------------------------------------------
-- a nurse could mark their own papers as verified, or point at someone else's file
drop policy if exists nurse_docs_w on nurse_documents;
create policy nurse_docs_w on nurse_documents for insert to authenticated
  with check (nurse_id = current_nurse_id() and not verified and file_path like auth.uid()::text || '/%');
-- reports and handovers are written by submit_visit_report and submit_handover, which check the visit and the photos
drop policy if exists nurse_reports_w on shift_reports;
drop policy if exists nurse_handover_w on handovers;

-- ---------------------------------------------------------------------
-- 6. Functions that were open to more people than intended
-- ---------------------------------------------------------------------
-- 022 replaced this one and it became open again; only the server calls it
revoke all on function submit_payment(uuid, numeric, text, text, text, text) from public, anon, authenticated;
grant execute on function submit_payment(uuid, numeric, text, text, text, text) to service_role;
-- used inside other functions only
revoke all on function nurse_busy(uuid, timestamptz, timestamptz, uuid[]), sessions_scope(uuid, text), sessions_text(uuid[]), offer_minutes(uuid)
  from public, anon, authenticated;
revoke all on function review_nurse_docs(uuid, boolean, text), report_emergency(uuid, text), submit_my_docs(text, date) from public, anon;
grant execute on function review_nurse_docs(uuid, boolean, text), report_emergency(uuid, text), submit_my_docs(text, date) to authenticated, service_role;
-- from now on a new function is closed until it is granted by name
alter default privileges for role postgres revoke execute on functions from public;

-- ---------------------------------------------------------------------
-- 7. Public forms: a limit per internet connection
-- ---------------------------------------------------------------------
create table if not exists public_form_hits (
  id   bigserial primary key,
  form text not null,
  ip   inet not null,
  at   timestamptz not null default now()
);
create index if not exists public_form_hits_ip on public_form_hits (form, ip, at);
alter table public_form_hits enable row level security;
revoke all on public_form_hits from public, anon, authenticated;

-- The visitor's address as our own proxies saw it. The left part of the header can be typed by the visitor,
-- so read from the right and skip the server's internal addresses.
create or replace function visitor_ip() returns inet
language plpgsql stable set search_path = public as $$
declare parts text[]; a inet;
begin
  parts := string_to_array(coalesce(nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-forwarded-for', ''), ',');
  for i in reverse coalesce(array_length(parts, 1), 0) .. 1 loop
    begin a := trim(parts[i])::inet; exception when others then return null; end;
    if not (a <<= any (array['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '127.0.0.0/8', '::1/128', 'fc00::/7', '::ffff:0:0/96']::inet[])) then
      return case when family(a) = 6 then network(set_masklen(a, 64))::inet else a end;
    end if;
  end loop;
  return null;
end $$;
revoke all on function visitor_ip() from public, anon, authenticated;

-- Mobile networks put many people behind one address, so the limits are wide: they stop floods, not families.
create or replace function limit_public_form(p_form text, p_hour int, p_day int) returns void
language plpgsql security definer set search_path = public as $$
declare v_ip inet; h int; d int;
begin
  if coalesce(auth.role(), '') = 'service_role' or is_staff() then return; end if;   -- our server and the team
  v_ip := visitor_ip();
  if v_ip is null then return; end if;
  delete from public_form_hits where at < now() - interval '1 day';                  -- addresses are not kept
  select count(*) filter (where at > now() - interval '1 hour'), count(*) into h, d from public_form_hits where form = p_form and ip = v_ip;
  if h >= p_hour or d >= p_day then raise exception 'فيه طلبات كتير اتبعتت من نفس الشبكة. جرّب بعد شوية أو كلمنا على واتساب'; end if;
  insert into public_form_hits (form, ip) values (p_form, v_ip);
end $$;
revoke all on function limit_public_form(text, int, int) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 8. Booking and applying with someone else's phone number
-- ---------------------------------------------------------------------
do $$
declare src text; f regprocedure; old text;
begin
  -- booking: while a request is still open, a new form cannot move that patient to another address or change what is recorded
  select p.oid::regprocedure into strict f from pg_proc p where p.proname = 'public_book' and p.pronamespace = 'public'::regnamespace;
  src := pg_get_functiondef(f);
  old := $a$where customer_id = c.id and lower(trim(full_name)) = lower(trim(p_patient_name)) order by created_at desc limit 1;$a$;
  if position(old in src) = 0 then raise exception 'public_book: patient anchor not found'; end if;
  src := replace(src, old, replace(old, 'order by created_at', 'order by (trim(address) = trim(p_address)) desc, created_at') || $a$
  if pid is not null and exists (select 1 from requests x where x.patient_id = pid and x.status not in ('completed', 'cancelled')) then
    if exists (select 1 from patients x where x.id = pid and trim(x.address) = trim(p_address) and x.zone_id is not distinct from p_zone
                 and (nullif(trim(p_diagnosis), '') is null or x.diagnosis is null or trim(x.diagnosis) = trim(p_diagnosis))
                 and (nullif(trim(p_allergies), '') is null or x.allergies is null or trim(x.allergies) = trim(p_allergies))
                 and (p_age is null or x.age is null or x.age = p_age)) then
      p_lat := null; p_lng := null; p_district := null;   -- same patient, same place: keep the saved location
    else
      pid := null;                                        -- different details: a separate file, the open request is untouched
    end if;
  end if;$a$);
  old := $a$if p_partner_code is not null and trim(p_partner_code) <> ''$a$;
  if position(old in src) = 0 then raise exception 'public_book: limit anchor not found'; end if;
  src := replace(src, old, 'perform limit_public_form(''book'', 8, 25);' || chr(10) || '  ' || old);
  execute src;

  -- applying: knowing a phone number no longer opens that person's application page
  select p.oid::regprocedure into strict f from pg_proc p where p.proname = 'public_apply' and p.pronamespace = 'public'::regnamespace;
  src := pg_get_functiondef(f);
  old := $a$return jsonb_build_object('token', a.token, 'stage', a.stage, 'existing', true);$a$;
  if position(old in src) = 0 then raise exception 'public_apply: existing anchor not found'; end if;
  src := replace(src, old, $a$return jsonb_build_object('existing', true);$a$);
  old := '-- automatic screen';
  if position(old in src) = 0 then raise exception 'public_apply: limit anchor not found'; end if;
  src := replace(src, old, 'perform limit_public_form(''apply'', 8, 25);' || chr(10) || '  ' || old);
  execute src;
end $$;
