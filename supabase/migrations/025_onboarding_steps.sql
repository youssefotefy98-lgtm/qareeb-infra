-- 025: provider onboarding in five clear steps
--   1 apply -> 2 interview accepted -> 3 orientation accepted -> 4 papers, criminal record and contract -> 5 activated
--
-- applicant_stage:
--   applied / screening -> step 1 done, picks an interview time        interview  -> step 2
--   orientation (new)   -> passed the interview, picks a session       documents  -> passed orientation: account made, step 4
--   accepted            -> activated (step 5)
-- The nurse account made at step 4 stays 'onboarding' until the papers are approved AND the contract is accepted;
-- then it becomes 'approved' by itself. Until then the nurse is in no list that hands out requests.
--
-- A new enum value cannot be used in the transaction that adds it: here it appears only inside plpgsql bodies.
alter type applicant_stage add value if not exists 'orientation' after 'interview';

-- ---------- orientation sessions ----------
create table if not exists orientation_sessions (
  id           uuid primary key default gen_random_uuid(),
  starts_at    timestamptz not null,
  minutes      smallint not null default 120 check (minutes between 15 and 600),
  mode         text not null default 'online' check (mode in ('online', 'in_person')),
  place        text not null check (trim(place) <> ''),      -- meeting link, or the address
  capacity     smallint not null default 10 check (capacity between 1 and 200),
  cancelled_at timestamptz,
  created_by   uuid references profiles(id) default auth.uid(),
  created_at   timestamptz not null default now()
);
create index if not exists orientation_sessions_when on orientation_sessions (starts_at) where cancelled_at is null;
alter table orientation_sessions enable row level security;
drop policy if exists orientation_staff on orientation_sessions;
create policy orientation_staff on orientation_sessions for all to authenticated using (is_staff()) with check (is_staff());
grant select, insert, update on orientation_sessions to authenticated;
grant all on orientation_sessions to service_role;
drop trigger if exists orientation_sessions_audit on orientation_sessions;
create trigger orientation_sessions_audit after insert or update or delete on orientation_sessions for each row execute function audit_row();

alter table applicants add column if not exists stage_since timestamptz not null default now();
alter table applicants add column if not exists interview_scores jsonb;            -- { question key: points }
alter table applicants add column if not exists orientation_id uuid references orientation_sessions(id);
alter table applicants add column if not exists orientation_reminded smallint not null default 0;  -- 1 = day before, 2 = two hours before
alter table applicants add column if not exists orientation_missed smallint not null default 0;
alter table applicants add column if not exists orientation_passed_at timestamptz;
alter table applicants add column if not exists orientation_note text;
alter table applicants add column if not exists activated_at timestamptz;
create index if not exists applicants_orientation on applicants (orientation_id) where orientation_id is not null;
create index if not exists applicants_nurse on applicants (nurse_id) where nurse_id is not null;

-- how long each person has been waiting in the current step
alter table applicants disable trigger user;
update applicants set stage_since = coalesce(decided_at, updated_at, created_at);
update applicants set score = score * 10 where score between 1 and 10;            -- the old mark was out of 10
alter table applicants enable trigger user;
create or replace function applicant_stage_since() returns trigger language plpgsql as $$
begin
  if new.stage is distinct from old.stage then new.stage_since := now(); end if;
  return new;
end $$;
drop trigger if exists applicants_stage_since on applicants;
create trigger applicants_stage_since before update of stage on applicants for each row execute function applicant_stage_since();

-- "28/12 الساعة 07:00 م"
create or replace function cairo_label(p_at timestamptz) returns text language sql stable set search_path = public as $$
  select to_char(p_at at time zone 'Africa/Cairo', 'DD/MM الساعة HH12:MI')
      || case when extract(hour from p_at at time zone 'Africa/Cairo') >= 12 then ' م' else ' ص' end
$$;

-- ---------- events to n8n: same as 020 plus the orientation session and the criminal-record deadline ----------
create or replace function hiring_event(p_applicant uuid, p_event text, p_note text default null)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_url    text := (select value #>> '{}' from settings where key = 'n8n_hiring_url');
  v_secret text := (select value #>> '{}' from settings where key = 'n8n_webhook_secret');
  a applicants; o orientation_sessions; n nurses; mins int := setting_int('interview_minutes', 20);
begin
  if v_url is null or v_url = '' then return; end if;
  select * into a from applicants where id = p_applicant;
  select * into o from orientation_sessions where id = a.orientation_id;
  select * into n from nurses where id = a.nurse_id;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object(
      'event', p_event, 'note', p_note,
      'applicant', jsonb_build_object('id', a.id, 'name', a.full_name, 'phone', a.phone, 'email', a.email, 'gender', a.gender,
        'category', a.category, 'stage', a.stage, 'token', a.token, 'district', a.district, 'experience_years', a.experience_years,
        'skills', a.skills, 'reject_reason', a.reject_reason, 'meet_link', a.meet_link,
        'has_criminal_record', a.has_criminal_record, 'criminal_waived_until', to_char(n.criminal_waived_until, 'DD/MM/YYYY'),
        'calendar_event_id', a.calendar_event_id, 'old_event_id', a.old_event_id),
      'interview', case when a.interview_at is null then null else jsonb_build_object(
        'start', to_char(a.interview_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'end', to_char((a.interview_at + make_interval(mins => mins)) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'label', cairo_label(a.interview_at)) end,
      'orientation', case when o.id is null then null else jsonb_build_object(
        'label', cairo_label(o.starts_at), 'minutes', o.minutes, 'mode', o.mode, 'place', o.place) end,
      'interviewer', jsonb_build_object('name', setting_text('interviewer_name'), 'email', nullif(setting_text('interviewer_email'), ''),
        'whatsapp', nullif(setting_text('interviewer_whatsapp'), ''))),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-qareeb-secret', coalesce(v_secret, '')),
    timeout_milliseconds := 5000);
exception when others then
  raise warning 'hiring_event failed: %', sqlerrm;
end $$;

-- ---------- step 2: interview result ----------
-- p_score is now out of 100 (the sum of interview_scores)
create or replace function decide_applicant(p_applicant uuid, p_pass boolean, p_note text default null, p_score smallint default null)
returns void language plpgsql security definer set search_path = public as $$
declare a applicants;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  select * into a from applicants where id = p_applicant for update;
  if a.id is null then raise exception 'مش موجود'; end if;
  if a.stage not in ('applied', 'screening', 'interview') then raise exception 'المتقدم ده عدّى خطوة الإنترفيو خلاص، حدّث الصفحة'; end if;
  if not p_pass and coalesce(trim(p_note), '') = '' then raise exception 'اكتب سبب الرفض (بيوصله برسالة محترمة)'; end if;
  update applicants set stage = case when p_pass then 'orientation' else 'rejected' end::applicant_stage,
    notes = coalesce(nullif(trim(p_note), ''), notes), score = coalesce(p_score, score),
    reject_reason = case when p_pass then null else trim(p_note) end, decided_by = auth.uid(), decided_at = now()
  where id = p_applicant;
  perform hiring_event(p_applicant, case when p_pass then 'hiring_interview_passed' else 'hiring_rejected' end, nullif(trim(p_note), ''));
end $$;

-- 'documents' is reached only by passing the orientation
create or replace function move_applicant(p_applicant uuid, p_stage text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Only management'; end if;
  if p_stage <> 'screening' then raise exception 'مرحلة مش معروفة'; end if;
  update applicants set stage = 'screening', screen_note = null where id = p_applicant and stage = 'applied';
  if not found then raise exception 'المتقدم ده اتنقل خلاص، حدّث الصفحة'; end if;
  perform hiring_event(p_applicant, 'hiring_screened');
end $$;

-- ---------- step 3: orientation ----------
-- sessions the applicant can still join; the link or address is shown only after booking
create or replace function orientation_slots(p_token uuid)
returns table (id uuid, starts_at timestamptz, minutes smallint, mode text, seats int)
language plpgsql stable security definer set search_path = public as $$
declare me applicants;
begin
  select * into me from applicants a where a.token = p_token;
  if me.id is null or me.stage <> 'orientation' then return; end if;
  return query
    select s.id, s.starts_at, s.minutes, s.mode, s.capacity - count(a.id)::int
    from orientation_sessions s left join applicants a on a.orientation_id = s.id and a.id <> me.id
    where s.cancelled_at is null and s.starts_at > now() + interval '2 hours'
    group by s.id having s.capacity > count(a.id)
    order by s.starts_at;
end $$;

create or replace function book_orientation(p_token uuid, p_session uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a applicants; s orientation_sessions; cur orientation_sessions;
begin
  select * into a from applicants where token = p_token for update;
  if a.id is null then raise exception 'اللينك مش صحيح'; end if;
  if a.stage <> 'orientation' then raise exception 'مش محتاج تحجز أورينتيشن دلوقتي'; end if;
  if a.orientation_id = p_session then return public_applicant(p_token); end if;
  select * into cur from orientation_sessions where id = a.orientation_id;
  if cur.id is not null and cur.starts_at < now() + interval '2 hours' then raise exception 'الأورينتيشن قرب، لو محتاج تغيّره كلمنا على واتساب'; end if;
  select * into s from orientation_sessions where id = p_session for update;   -- two people cannot take the last seat
  if s.id is null or s.cancelled_at is not null or s.starts_at < now() + interval '2 hours'
     or (select count(*) from applicants x where x.orientation_id = s.id) >= s.capacity then
    raise exception 'الميعاد ده اكتمل أو مش متاح، اختار ميعاد تاني';
  end if;
  update applicants set orientation_id = s.id,
    orientation_reminded = case when s.starts_at < now() + interval '26 hours' then 1 else 0 end   -- booked for tomorrow: the confirmation is the first reminder
  where id = a.id;
  perform hiring_event(a.id, 'hiring_orientation_booked');
  return public_applicant(p_token);
end $$;

-- management cancels a session: whoever booked it picks another one
create or replace function cancel_orientation(p_session uuid)
returns int language plpgsql security definer set search_path = public as $$
declare r record; k int := 0;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  update orientation_sessions set cancelled_at = now() where id = p_session and cancelled_at is null;
  if not found then return 0; end if;
  for r in select id from applicants where orientation_id = p_session and stage = 'orientation' loop
    perform hiring_event(r.id, 'hiring_orientation_cancelled');       -- sent first: the message names the cancelled time
    update applicants set orientation_id = null, orientation_reminded = 0 where id = r.id;
    k := k + 1;
  end loop;
  return k;
end $$;

-- management: result of the orientation. pass | absent | repeat | reject
create or replace function decide_orientation(p_applicant uuid, p_result text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare a applicants; v_note text := nullif(trim(p_note), '');
begin
  if not is_staff() then raise exception 'Only management'; end if;
  select * into a from applicants where id = p_applicant for update;
  if a.id is null then raise exception 'مش موجود'; end if;
  if a.stage <> 'orientation' then raise exception 'المتقدم ده مش في خطوة الأورينتيشن، حدّث الصفحة'; end if;
  if p_result = 'pass' then
    update applicants set stage = 'documents', orientation_passed_at = now(), orientation_note = coalesce(v_note, orientation_note) where id = a.id;
  elsif p_result in ('absent', 'repeat') then
    if p_result = 'repeat' and v_note is null then raise exception 'اكتب إيه اللي محتاج يراجعه (بيوصله في الرسالة)'; end if;
    update applicants set orientation_id = null, orientation_reminded = 0, orientation_note = coalesce(v_note, orientation_note),
      orientation_missed = orientation_missed + (p_result = 'absent')::int, stage_since = now() where id = a.id;
    perform hiring_event(a.id, 'hiring_orientation_' || p_result, v_note);
  elsif p_result = 'reject' then
    if v_note is null then raise exception 'اكتب سبب الرفض (بيوصله برسالة محترمة)'; end if;
    update applicants set stage = 'rejected', reject_reason = v_note, decided_by = auth.uid(), decided_at = now() where id = a.id;
    perform hiring_event(a.id, 'hiring_rejected', v_note);
  else
    raise exception 'نتيجة مش معروفة';
  end if;
end $$;

-- what the applicant sees on their link: every step and what is asked of them now
create or replace function public_applicant(p_token uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('name', split_part(a.full_name, ' ', 1), 'stage', a.stage, 'category', a.category,
    'interview_at', a.interview_at, 'meet_link', a.meet_link, 'screen_note', a.screen_note, 'reject_reason', a.reject_reason,
    'interviewer', setting_text('interviewer_name'), 'minutes', setting_int('interview_minutes', 20),
    'orientation', case when o.id is null then null else jsonb_build_object('id', o.id, 'starts_at', o.starts_at, 'minutes', o.minutes, 'mode', o.mode, 'place', o.place) end,
    'account', a.nurse_id is not null, 'docs_status', n.docs_status, 'contract', n.contract_accepted_at is not null)
  from applicants a left join orientation_sessions o on o.id = a.orientation_id left join nurses n on n.id = a.nurse_id
  where a.token = p_token
$$;

-- ---------- step 4: papers, criminal record, contract ----------
-- once the nurse account exists (created by /api/admin/nurses): same as 020, only for people who passed the orientation
create or replace function link_applicant_nurse(p_applicant uuid, p_nurse uuid)
returns void language plpgsql security definer set search_path = public as $$
declare a applicants;
begin
  if not is_staff() and coalesce(auth.role(), '') <> 'service_role' then raise exception 'Only management'; end if;
  select * into a from applicants where id = p_applicant;
  if a.stage::text <> 'documents' then raise exception 'لازم يعدّي الأورينتيشن الأول'; end if;
  update applicants set nurse_id = p_nurse where id = p_applicant;
  update nurses set gender = coalesce(gender, a.gender), zone_ids = case when zone_ids = '{}' then a.zone_ids else zone_ids end,
                    notes = coalesce(notes, '') || case when a.experience_years is not null then 'خبرة ' || a.experience_years || ' سنة. ' else '' end
                            || case when array_length(a.skills, 1) > 0 then 'مهارات: ' || array_to_string(a.skills, '، ') else '' end
  where id = p_nurse;
  perform hiring_event(p_applicant, 'hiring_hired');
end $$;

-- Approving needs the criminal record, or a postponement that is still running
create or replace function review_nurse_docs(p_nurse uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_app uuid;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  if not p_approve and coalesce(trim(p_note), '') = '' then raise exception 'اكتب سبب الرفض عشان الممرض يعرف يصلّح إيه'; end if;
  if p_approve and not exists (select 1 from nurse_documents where nurse_id = p_nurse and kind = 'criminal_record')
     and coalesce((select criminal_waived_until from nurses where id = p_nurse), current_date - 1) < current_date then
    raise exception 'الفيش لسه مش مرفوع. استنى يرفعه، أو أجّله بمدة محددة وبعدين وافق';
  end if;
  update nurses set docs_status = case when p_approve then 'approved' else 'rejected' end,
                    docs_note = nullif(trim(p_note), ''), docs_reviewed_at = now(), docs_reviewed_by = auth.uid()
  where id = p_nurse;
  update nurse_documents set verified = p_approve where nurse_id = p_nurse;
  if not p_approve then
    select id into v_app from applicants where nurse_id = p_nurse order by created_at desc limit 1;
    if v_app is not null then perform hiring_event(v_app, 'hiring_docs_rejected', trim(p_note)); end if;
  end if;
end $$;

-- A postponed criminal record can be uploaded after the other papers were approved; management is told to check it
create or replace function late_criminal_record() returns trigger language plpgsql security definer set search_path = public as $$
declare v_app uuid;
begin
  if new.kind = 'criminal_record' and exists (select 1 from nurses where id = new.nurse_id and docs_status = 'approved') then
    select id into v_app from applicants where nurse_id = new.nurse_id order by created_at desc limit 1;
    if v_app is not null then perform hiring_event(v_app, 'hiring_criminal_uploaded'); end if;
  end if;
  return new;
end $$;
drop trigger if exists nurse_docs_late_criminal on nurse_documents;
create trigger nurse_docs_late_criminal after insert on nurse_documents for each row execute function late_criminal_record();

-- Every morning: remind 7 days and 1 day before the postponement ends; when it ends, new requests stop until it is uploaded.
-- Visits already confirmed stay. Only nurses whose record was postponed are touched.
create or replace function check_criminal_waivers()
returns int language plpgsql security definer set search_path = public as $$
declare r record; k int := 0; d date := (now() at time zone 'Africa/Cairo')::date;
begin
  for r in
    select n.id, n.criminal_waived_until as till, a.id as app
    from nurses n left join lateral (select id from applicants where nurse_id = n.id order by created_at desc limit 1) a on true
    where n.criminal_waived_until is not null and n.status in ('approved', 'onboarding') and n.docs_status = 'approved'
      and n.criminal_waived_until <= d + 7
      and not exists (select 1 from nurse_documents x where x.nurse_id = n.id and x.kind = 'criminal_record')
  loop
    if r.till < d then
      update nurses set docs_status = 'rejected', docs_note = 'مدة تأجيل الفيش خلصت. ارفع الفيش والتشبيه وابعت ورقك للمراجعة عشان الطلبات ترجع توصلك.' where id = r.id;
      if r.app is not null then perform hiring_event(r.app, 'hiring_criminal_expired'); end if;
      k := k + 1;
    elsif r.till in (d + 7, d + 1) and r.app is not null then
      perform hiring_event(r.app, 'hiring_criminal_due');
      k := k + 1;
    end if;
  end loop;
  return k;
end $$;
select cron.unschedule(jobid) from cron.job where jobname = 'qareeb-criminal-waivers';
select cron.schedule('qareeb-criminal-waivers', '0 8 * * *', 'select public.check_criminal_waivers();');

-- ---------- step 5: activation, by itself once papers and contract are both done ----------
create or replace function activate_nurse() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.docs_status = 'approved' and new.contract_accepted_at is not null and new.status = 'onboarding' then
    new.status := 'approved';
  end if;
  return new;
end $$;
drop trigger if exists nurses_activate on nurses;
create trigger nurses_activate before update of docs_status, contract_accepted_at on nurses for each row execute function activate_nurse();

create or replace function applicant_on_docs() returns trigger language plpgsql security definer set search_path = public as $$
declare v_app uuid;
begin
  if new.docs_status = 'approved' and new.contract_accepted_at is not null and new.status = 'approved' then
    update applicants set stage = 'accepted', activated_at = now() where nurse_id = new.id and stage = 'documents' returning id into v_app;
    if v_app is not null then perform hiring_event(v_app, 'hiring_activated'); end if;
  end if;
  return new;
end $$;
drop trigger if exists nurses_applicant_accept on nurses;
create trigger nurses_applicant_accept after update of docs_status, contract_accepted_at, status on nurses for each row execute function applicant_on_docs();

-- ---------- reminders (same 10-minute job as the interviews) ----------
create or replace function remind_orientation()
returns int language plpgsql security definer set search_path = public as $$
declare r record; k int := 0;
begin
  for r in
    select a.id, case when s.starts_at <= now() + interval '2 hours' then 2 else 1 end as level
    from applicants a join orientation_sessions s on s.id = a.orientation_id
    where a.stage = 'orientation' and s.cancelled_at is null and s.starts_at > now()
      and ((a.orientation_reminded < 1 and s.starts_at <= now() + interval '24 hours')
        or (a.orientation_reminded < 2 and s.starts_at <= now() + interval '2 hours'))
  loop
    update applicants set orientation_reminded = r.level where id = r.id;
    perform hiring_event(r.id, 'hiring_orientation_reminder');
    k := k + 1;
  end loop;
  return k;
end $$;
select cron.unschedule(jobid) from cron.job where jobname = 'qareeb-orientation-reminders';
select cron.schedule('qareeb-orientation-reminders', '*/10 * * * *', 'select public.remind_orientation();');

-- the hiring board listens for changes, but the table was never published
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'applicants') then
    execute 'alter publication supabase_realtime add table applicants';
  end if;
end $$;

-- ---------- grants ----------
revoke all on function orientation_slots(uuid), book_orientation(uuid, uuid) from public;
grant execute on function orientation_slots(uuid), book_orientation(uuid, uuid) to anon, authenticated, service_role;
revoke all on function cancel_orientation(uuid), decide_orientation(uuid, text, text) from public, anon;
grant execute on function cancel_orientation(uuid), decide_orientation(uuid, text, text) to authenticated, service_role;
revoke all on function remind_orientation(), check_criminal_waivers(), late_criminal_record(), activate_nurse(), applicant_on_docs() from public, anon, authenticated;
