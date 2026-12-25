-- =========================================================
-- 051: what the written guarantee promises, the reading alert, and booking for a parent from abroad
--
-- 1. Papers: management cannot approve a nurse without the national ID, or (except an aide) the syndicate card.
--    Until now only the nurse's own "send for review" button checked them.
-- 2. A nurse drops out of a confirmed visit: the family is told at once, sees it on the tracking page, and can
--    cancel without any fee. A nurse who had set off is put back, so management can send someone else.
-- 3. A reading outside the limits a doctor approved alerts management. Off until the limits AND the doctor's name are saved.
-- 4. Whoever books may have a foreign number, with someone in Egypt we can call.
-- 5. The Google review link, shown to every customer who rated, whatever the rating.
-- =========================================================

alter type visit_event_type add value if not exists 'nurse_out';
alter type visit_event_type add value if not exists 'reading_alert';
alter type visit_event_type add value if not exists 'reading_alert_closed';

alter table visits
  add column if not exists nurse_out_at      timestamptz,     -- the nurse dropped out and nobody replaced them yet
  add column if not exists reading_alert     text,            -- the readings that were out of range
  add column if not exists reading_alert_at  timestamptz,
  add column if not exists reading_closed_at timestamptz,
  add column if not exists reading_closed_by uuid references profiles(id);
alter table requests
  add column if not exists local_name  text,                  -- someone in Egypt, when the customer is abroad
  add column if not exists local_phone text;

-- ---------- 1. Papers ----------
do $$
declare src text := pg_get_functiondef('public.review_nurse_docs(uuid,boolean,text)'::regprocedure);
begin
  if position('national_id' in src) = 0 then
    src := replace(src, '  if p_approve and not exists (select 1 from nurse_documents where nurse_id = p_nurse and kind = ''criminal_record'')',
$x$  if p_approve and not exists (select 1 from nurse_documents where nurse_id = p_nurse and kind = 'national_id') then
    raise exception 'صورة البطاقة لسه مش مرفوعة، فمش هينفع توافق على الورق';
  end if;
  if p_approve and (select category::text from nurses where id = p_nurse) is distinct from 'aide'
     and not exists (select 1 from nurse_documents where nurse_id = p_nurse and kind = 'syndicate_card') then
    raise exception 'كارنيه النقابة لسه مش مرفوع، فمش هينفع توافق على الورق';
  end if;
  if p_approve and not exists (select 1 from nurse_documents where nurse_id = p_nurse and kind = 'criminal_record')$x$);
    if position('national_id' in src) = 0 then raise exception 'review_nurse_docs: anchor not found'; end if;
    execute src;
  end if;
end $$;

-- ---------- 2. The nurse drops out ----------
-- marks the sessions and tells the family once
create or replace function mark_nurse_out(p_ids uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare hit uuid[]; r uuid;
begin
  with u as (
    update visits set nurse_out_at = now(), eta_at = null,
                      status = case when status in ('on_the_way', 'arrived') then 'confirmed' else status end
    where id = any(p_ids) and nurse_id is not null and nurse_out_at is null
      and status in ('scheduled', 'confirmed', 'on_the_way', 'arrived')
    returning id, request_id, starts_at)
  select array_agg(id order by starts_at), min(request_id::text)::uuid into hit, r from u;
  if hit is null then return; end if;
  insert into visit_events (visit_id, request_id, type, actor_id, note) values (hit[1], r, 'nurse_out', auth.uid(), sessions_text(hit));
end $$;
revoke all on function mark_nurse_out(uuid[]) from public, anon, authenticated;

-- another nurse took it, or the same nurse set off after all
create or replace function clear_nurse_out() returns trigger language plpgsql as $$
begin
  if old.nurse_out_at is not null
     and ((new.nurse_id is not null and new.nurse_id is distinct from old.nurse_id)
          or (new.status is distinct from old.status and new.status in ('on_the_way', 'arrived', 'started', 'handed_over', 'completed'))) then
    new.nurse_out_at := null;
  end if;
  return new;
end $$;
drop trigger if exists visits_clear_nurse_out on visits;
create trigger visits_clear_nurse_out before update of nurse_id, status on visits for each row execute function clear_nurse_out();

do $$
declare src text;
begin
  src := pg_get_functiondef('public.visit_problem(uuid,text,text)'::regprocedure);
  if position('mark_nurse_out' in src) = 0 then
    src := replace(src, 'update visits set problem_kind = p_kind, problem_at = now() where id = p_visit;',
      E'update visits set problem_kind = p_kind, problem_at = now() where id = p_visit;\n  if p_kind = ''cannot_go'' then perform mark_nurse_out(array[p_visit]); end if;');
    if position('mark_nurse_out' in src) = 0 then raise exception 'visit_problem: anchor not found'; end if;
    execute src;
  end if;

  src := pg_get_functiondef('public.open_sessions(uuid,text,text)'::regprocedure);
  if position('mark_nurse_out' in src) = 0 then
    src := replace(src, 'update visits set nurse_id = null, open_since = now() where id = any(ids);',
      E'perform mark_nurse_out(ids);\n  update visits set nurse_id = null, open_since = now() where id = any(ids);');
    if position('mark_nurse_out' in src) = 0 then raise exception 'open_sessions: anchor not found'; end if;
    execute src;
  end if;

  -- cancelling while the nurse is out counts as our cancellation: only finished sessions are charged, no fee
  src := pg_get_functiondef('public.refund_quote(uuid,text)'::regprocedure);
  if position('nurse_out_at' in src) = 0 then
    src := replace(src, 'if p_by = ''qareeb'' then',
      'if p_by = ''qareeb'' or exists (select 1 from visits where request_id = r.id and nurse_out_at is not null and status in (''scheduled'', ''confirmed'')) then');
    if position('nurse_out_at' in src) = 0 then raise exception 'refund_quote: anchor not found'; end if;
    execute src;
  end if;

  src := pg_get_functiondef('public.public_track(uuid)'::regprocedure);
  if position('nurse_out' in src) = 0 then
    src := replace(src, 'if r.status in (''confirmed'', ''in_progress'', ''completed'') then select',
                        'if r.status in (''confirmed'', ''in_progress'', ''completed'') and cur.nurse_out_at is null then select');
    src := replace(src, '''reports'', family_reports(r.id)', '''nurse_out'', cur.nurse_out_at is not null and r.status <> ''cancelled'',
    ''reports'', family_reports(r.id)');
    if position('cur.nurse_out_at is null' in src) = 0 or position('''nurse_out''' in src) = 0 then raise exception 'public_track: anchors not found'; end if;
    execute src;
  end if;
end $$;

-- ---------- 3. Readings outside the approved limits ----------
insert into settings (key, value) values ('vital_limits', '{}') on conflict (key) do nothing;
insert into settings (key, value) values ('google_review_url', '""') on conflict (key) do nothing;

-- Which readings are out of range, in words; null when none. A pressure written 13/8 is read as 130/80.
create or replace function readings_out_of_range(v jsonb, l jsonb) returns text
language plpgsql immutable set search_path = public as $$
declare res text[] := '{}'; bp text[]; s numeric; d numeric; x numeric; k record; t text;
begin
  t := translate(coalesce(v ->> 'bp', ''), '٠١٢٣٤٥٦٧٨٩', '0123456789');
  bp := regexp_match(t, '^\s*(\d{1,3}(?:\.\d+)?)\s*[/\\-]\s*(\d{1,3}(?:\.\d+)?)\s*$');
  if bp is not null then
    s := bp[1]::numeric; d := bp[2]::numeric;
    if s <= 30 then s := s * 10; d := d * 10; end if;
    if s > (l ->> 'sys_max')::numeric or s < (l ->> 'sys_min')::numeric or d > (l ->> 'dia_max')::numeric or d < (l ->> 'dia_min')::numeric then
      res := res || ('الضغط ' || trim_scale(s) || '/' || trim_scale(d));
    end if;
  end if;
  for k in select * from (values ('sugar', 'السكر'), ('pulse', 'النبض'), ('temp', 'الحرارة'), ('spo2', 'الأكسجين')) as q(key, label) loop
    if coalesce(v ->> k.key, '') ~ '^\d+(\.\d+)?$' then
      x := (v ->> k.key)::numeric;
      if x > (l ->> (k.key || '_max'))::numeric or x < (l ->> (k.key || '_min'))::numeric then res := res || (k.label || ' ' || trim_scale(x)); end if;
    end if;
  end loop;
  return nullif(array_to_string(res, '، '), '');
end $$;

create or replace function check_report_readings() returns trigger
language plpgsql security definer set search_path = public as $$
declare l jsonb; txt text; v visits; first_time boolean;
begin
  select value into l from settings where key = 'vital_limits';
  if jsonb_typeof(l) is distinct from 'object' or coalesce(trim(l ->> 'approved_by'), '') = '' then return new; end if;
  txt := readings_out_of_range(new.vitals, l);
  if txt is null then return new; end if;
  select * into v from visits where id = new.visit_id;
  first_time := v.reading_alert_at is null;
  update visits set reading_alert = txt, reading_alert_at = coalesce(reading_alert_at, now()) where id = v.id;
  -- an urgent patient already alerts management; the same visit alerts once
  if first_time and new.condition is distinct from 'urgent' then
    insert into visit_events (visit_id, request_id, type, actor_id, note) values (v.id, v.request_id, 'reading_alert', auth.uid(), txt);
  end if;
  return new;
exception when others then
  raise warning 'check_report_readings failed: %', sqlerrm;    -- the report itself is always saved
  return new;
end $$;
drop trigger if exists shift_reports_readings on shift_reports;
create trigger shift_reports_readings after insert on shift_reports for each row execute function check_report_readings();
revoke all on function check_report_readings(), clear_nurse_out() from public, anon, authenticated;
revoke all on function readings_out_of_range(jsonb, jsonb) from public, anon, authenticated;

create or replace function close_reading_alert(p_visit uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v visits;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  update visits set reading_closed_at = now(), reading_closed_by = auth.uid()
    where id = p_visit and reading_alert_at is not null and reading_closed_at is null returning * into v;
  if v.id is null then return; end if;
  insert into visit_events (visit_id, request_id, type, actor_id) values (v.id, v.request_id, 'reading_alert_closed', auth.uid());
end $$;
revoke all on function close_reading_alert(uuid) from public, anon;
grant execute on function close_reading_alert(uuid) to authenticated, service_role;

do $$
declare src text := pg_get_functiondef('public.admin_queue()'::regprocedure);
begin
  if position('reading_alert' in src) = 0 then
    src := replace(src, '    -- a nurse pressed the emergency button',
$x$    -- readings outside the approved limits. One line per visit: an open urgent alert covers them
    select 'reading_alert', 3, v.request_id, r.code, r.patient, concat_ws(' · ', v.reading_alert, n.full_name), r.customer_phone, v.reading_alert_at, v.id::text
    from visits v join req r on r.id = v.request_id left join nurses n on n.id = v.nurse_id
    where v.reading_alert_at is not null and v.reading_closed_at is null and v.urgent_at is null
    union all
    -- a nurse pressed the emergency button$x$);
    if position('reading_alert' in src) = 0 then raise exception 'admin_queue: anchor not found'; end if;
    execute src;
  end if;
end $$;

-- ---------- 4. Booking from abroad ----------
-- the signature grows, so the old one goes first: two versions of one name would make the call ambiguous.
-- Named calls from a page or the bot opened before the update still work.
do $$
declare src text; old_sig regprocedure := to_regprocedure('public.public_book(text,text,text,smallint,text,text,smallint,smallint,timestamptz,boolean,text,text,text,text,text,boolean,text,double precision,double precision,text,smallint)');
begin
  if old_sig is null then return; end if;
  src := pg_get_functiondef(old_sig);
  src := replace(src, 'p_package smallint DEFAULT NULL::smallint)', 'p_package smallint DEFAULT NULL::smallint, p_local_name text DEFAULT NULL::text, p_local_phone text DEFAULT NULL::text)');
  src := replace(src, 'pk packages;', E'pk packages;\n  v_local text := regexp_replace(coalesce(p_local_phone, ''''), ''[^0-9]'', '''', ''g'');');
  src := replace(src, 'if v_phone !~ ''^01[0125][0-9]{8}$'' then raise exception ''رقم الموبايل مش صحيح''; end if;',
$x$if v_local like '0020%' then v_local := substr(v_local, 3); end if;
  if v_local like '20%' and length(v_local) = 12 then v_local := '0' || substr(v_local, 3); end if;
  if v_local <> '' and v_local !~ '^01[0125][0-9]{8}$' then raise exception 'رقم اللي في مصر مش صحيح'; end if;
  -- a foreign number is written with its country code, and needs someone in Egypt we can call
  if v_phone !~ '^01[0125][0-9]{8}$' then
    if trim(coalesce(p_phone, '')) !~ '^(\+|00)' then raise exception 'رقم الموبايل مش صحيح'; end if;
    v_phone := regexp_replace(v_phone, '^00', '');
    if v_phone ~ '^20' or v_phone !~ '^[1-9][0-9]{8,14}$' then raise exception 'رقم الموبايل مش صحيح'; end if;
    if v_local = '' or coalesce(trim(p_local_name), '') = '' then raise exception 'اكتب اسم ورقم حد في مصر نكلمه يوم الزيارة'; end if;
    v_phone := '+' || v_phone;
  end if;$x$);
  src := replace(src, 'terms_accepted_at, package_id)', 'terms_accepted_at, package_id, local_name, local_phone)');
  src := replace(src, 'now(), pk.id)', 'now(), pk.id, case when v_local <> '''' then nullif(left(trim(p_local_name), 80), '''') end, nullif(v_local, ''''))');
  if position('p_local_phone text' in src) = 0 or position('v_local text' in src) = 0 or position('v_phone := ''+''' in src) = 0
     or position('local_name, local_phone)' in src) = 0 or position('nullif(v_local' in src) = 0 then raise exception 'public_book: anchors not found'; end if;
  execute format('drop function %s', old_sig);
  execute src;
end $$;
do $$
declare f regprocedure := 'public.public_book'::regproc::regprocedure;
begin
  execute format('revoke all on function %s from public', f);
  execute format('grant execute on function %s to anon, authenticated, service_role', f);
end $$;

-- management's messages carry the contact in Egypt
do $$
declare src text := pg_get_functiondef('public.notify_visit_event()'::regprocedure);
begin
  if position('local_phone' in src) = 0 then
    src := replace(src, 'jsonb_build_object(''name'', c.full_name, ''phone'', c.phone)', 'jsonb_build_object(''name'', c.full_name, ''phone'', c.phone, ''local_name'', r.local_name, ''local_phone'', r.local_phone)');
    if position('local_phone' in src) = 0 then raise exception 'notify_visit_event: anchor not found'; end if;
    execute src;
  end if;
end $$;

-- ---------- 5. Google review link ----------
create or replace function public_contact() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('whatsapp', nullif((select value #>> '{}' from settings where key = 'support_whatsapp'), ''),
                            'review_url', (select value #>> '{}' from settings where key = 'google_review_url' and value #>> '{}' like 'https://%'))
$$;
revoke all on function public_contact() from public;
grant execute on function public_contact() to anon, authenticated;
