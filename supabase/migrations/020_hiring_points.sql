-- 020: hiring cycle, interview booking, criminal-record waiver, freelance contract, points leaderboard
--
-- Hiring (applicant_stage):
--   applied    -> filled the form, did not pass the automatic screen (kept, see screen_note)
--   screening  -> passed the screen, waiting to pick an interview time from the link
--   interview  -> booked: event on the interviewer's Google Calendar with a Meet link (n8n), reminders before
--   documents  -> passed the interview: nurse account created, uploads papers and accepts the contract
--   accepted   -> papers approved, works on the platform
--   rejected   -> with a reason; can apply again after 90 days
-- No test and no trial period (management removes a nurse with poor ratings).

-- ---------- applicants ----------
alter table applicants add column if not exists token uuid not null default gen_random_uuid();
create unique index if not exists applicants_token on applicants (token);
alter table applicants add column if not exists email text;
alter table applicants add column if not exists gender text check (gender in ('male', 'female'));
alter table applicants add column if not exists experience_years smallint;
alter table applicants add column if not exists skills text[] not null default '{}';
alter table applicants add column if not exists district text;
alter table applicants add column if not exists days_note text;
alter table applicants add column if not exists has_syndicate boolean;
alter table applicants add column if not exists has_criminal_record boolean;
alter table applicants add column if not exists screen_note text;
alter table applicants add column if not exists meet_link text;
alter table applicants add column if not exists calendar_event_id text;
alter table applicants add column if not exists old_event_id text;
alter table applicants add column if not exists reminded_at timestamptz;
alter table applicants add column if not exists decided_by uuid references profiles(id);
alter table applicants add column if not exists decided_at timestamptz;
alter table applicants add column if not exists reject_reason text;
alter table applicants add column if not exists updated_at timestamptz not null default now();
create index if not exists applicants_stage on applicants (stage, interview_at);
create index if not exists applicants_phone on applicants (phone);

alter table applicants enable row level security;
drop policy if exists applicants_staff on applicants;
create policy applicants_staff on applicants for all using (is_staff()) with check (is_staff());
grant select, insert, update on applicants to authenticated;
drop trigger if exists applicants_audit on applicants;
create trigger applicants_audit after insert or update or delete on applicants for each row execute function audit_row();
drop trigger if exists applicants_touch on applicants;
create trigger applicants_touch before update on applicants for each row execute function touch_updated_at();

insert into settings (key, value) values
  ('interview_days', '[0,1,2,3,4]'::jsonb),           -- 0 = Sunday ... 6 = Saturday (Cairo)
  ('interview_from', '"19:00"'::jsonb),
  ('interview_to', '"22:00"'::jsonb),
  ('interview_minutes', '20'::jsonb),
  ('interviewer_name', '"محمد سامح"'::jsonb),
  ('interviewer_email', '""'::jsonb),
  ('interviewer_whatsapp', '""'::jsonb),
  ('n8n_hiring_url', to_jsonb('http://n8n-n8n-1:5678/webhook/qareeb-hiring'::text))
on conflict (key) do nothing;

-- ---------- events to n8n (WhatsApp messages, Google Calendar) ----------
create or replace function hiring_event(p_applicant uuid, p_event text, p_note text default null)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_url    text := (select value #>> '{}' from settings where key = 'n8n_hiring_url');
  v_secret text := (select value #>> '{}' from settings where key = 'n8n_webhook_secret');
  a applicants; mins int := setting_int('interview_minutes', 20);
begin
  if v_url is null or v_url = '' then return; end if;
  select * into a from applicants where id = p_applicant;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object(
      'event', p_event, 'note', p_note,
      'applicant', jsonb_build_object('id', a.id, 'name', a.full_name, 'phone', a.phone, 'email', a.email, 'gender', a.gender,
        'category', a.category, 'stage', a.stage, 'token', a.token, 'district', a.district, 'experience_years', a.experience_years,
        'skills', a.skills, 'reject_reason', a.reject_reason, 'meet_link', a.meet_link,
        'calendar_event_id', a.calendar_event_id, 'old_event_id', a.old_event_id),
      'interview', case when a.interview_at is null then null else jsonb_build_object(
        'start', to_char(a.interview_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'end', to_char((a.interview_at + make_interval(mins => mins)) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'label', to_char(a.interview_at at time zone 'Africa/Cairo', 'DD/MM الساعة HH12:MI') || case when extract(hour from a.interview_at at time zone 'Africa/Cairo') >= 12 then ' م' else ' ص' end) end,
      'interviewer', jsonb_build_object('name', setting_text('interviewer_name'), 'email', nullif(setting_text('interviewer_email'), ''),
        'whatsapp', nullif(setting_text('interviewer_whatsapp'), ''))),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-qareeb-secret', coalesce(v_secret, '')),
    timeout_milliseconds := 5000);
exception when others then
  raise warning 'hiring_event failed: %', sqlerrm;
end $$;

-- ---------- apply (public form / hiring chat) ----------
create or replace function public_apply(
  p_name text, p_phone text, p_gender text, p_category text, p_has_license boolean, p_has_syndicate boolean,
  p_experience smallint, p_skills text[], p_zones smallint[], p_district text, p_days text,
  p_email text default null, p_source text default null, p_has_criminal boolean default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  a applicants; note text; ok boolean := true; cat nurse_category;
begin
  if v_phone like '20%' and length(v_phone) = 12 then v_phone := '0' || substr(v_phone, 3); end if;
  if v_phone !~ '^01[0125][0-9]{8}$' then raise exception 'رقم الموبايل مش صحيح'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'اكتب اسمك'; end if;
  if p_category not in ('specialist', 'technician', 'aide') then raise exception 'اختار إنت ممرض ولا مساعد تمريض'; end if;
  cat := p_category::nurse_category;
  if exists (select 1 from nurses where phone = v_phone) then raise exception 'الرقم ده مسجل عندنا كممرض. ادخل على التطبيق، ولو نسيت الباسورد كلم الإدارة'; end if;

  select * into a from applicants where phone = v_phone and created_at > now() - interval '90 days' order by created_at desc limit 1;
  if a.id is not null and a.stage <> 'rejected' then
    return jsonb_build_object('token', a.token, 'stage', a.stage, 'existing', true);
  end if;
  if a.id is not null and a.stage = 'rejected' then
    raise exception 'قدمت معانا قريب. تقدر تقدم تاني بعد % يوم', greatest(1, 90 - (current_date - a.created_at::date));
  end if;

  -- automatic screen
  if coalesce(array_length(p_zones, 1), 0) = 0 or not exists (select 1 from zones where id = any(p_zones) and active) then
    ok := false; note := 'خارج المناطق اللي بنغطيها';
  elsif cat <> 'aide' and not (coalesce(p_has_license, false) and coalesce(p_has_syndicate, false)) then
    ok := false; note := 'ممرض من غير ترخيص مزاولة أو كارنيه نقابة';
  end if;

  insert into applicants (full_name, phone, email, gender, category, zone_ids, has_license, has_syndicate, has_criminal_record,
                          experience_years, skills, district, days_note, source, stage, screen_note)
  values (trim(p_name), v_phone, nullif(lower(trim(p_email)), ''), nullif(p_gender, ''), cat, coalesce(p_zones, '{}'),
          p_has_license, p_has_syndicate, p_has_criminal, p_experience, coalesce(p_skills, '{}'),
          nullif(trim(p_district), ''), nullif(trim(p_days), ''), nullif(trim(p_source), ''),
          case when ok then 'screening' else 'applied' end::applicant_stage, note)
  returning * into a;
  perform hiring_event(a.id, case when ok then 'hiring_screened' else 'hiring_not_matched' end, note);
  return jsonb_build_object('token', a.token, 'stage', a.stage, 'existing', false, 'note', note);
end $$;

-- ---------- interview slots (from the interviewer's weekly hours) ----------
create or replace function interview_slots(p_token uuid)
returns table (slot timestamptz, label text)
language plpgsql stable security definer set search_path = public as $$
declare
  days int[] := (select array(select jsonb_array_elements_text(value)::int) from settings where key = 'interview_days');
  t_from time := coalesce(nullif(setting_text('interview_from'), ''), '19:00')::time;
  t_to time := coalesce(nullif(setting_text('interview_to'), ''), '22:00')::time;
  mins int := greatest(setting_int('interview_minutes', 20), 10);
  me applicants; d date; t time; s timestamptz;
begin
  select * into me from applicants where token = p_token;
  if me.id is null then return; end if;
  for i in 0 .. 9 loop
    d := (now() at time zone 'Africa/Cairo')::date + i;
    continue when not (extract(dow from d)::int = any(coalesce(days, '{0,1,2,3,4}')));
    t := t_from;
    while t + make_interval(mins => mins) <= t_to loop
      s := (d + t) at time zone 'Africa/Cairo';
      if s > now() + interval '3 hours'
         and not exists (select 1 from applicants o where o.interview_at = s and o.stage = 'interview' and o.id <> me.id) then
        slot := s;
        label := to_char(s at time zone 'Africa/Cairo', 'HH12:MI') || case when extract(hour from s at time zone 'Africa/Cairo') >= 12 then ' م' else ' ص' end;
        return next;
      end if;
      t := t + make_interval(mins => mins);
    end loop;
  end loop;
end $$;

create or replace function public_applicant(p_token uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('name', split_part(full_name, ' ', 1), 'stage', stage, 'category', category,
    'interview_at', interview_at, 'meet_link', meet_link, 'screen_note', screen_note, 'reject_reason', reject_reason,
    'interviewer', setting_text('interviewer_name'), 'minutes', setting_int('interview_minutes', 20))
  from applicants where token = p_token
$$;

create or replace function book_interview(p_token uuid, p_at timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a applicants; rebook boolean;
begin
  select * into a from applicants where token = p_token for update;
  if a.id is null then raise exception 'اللينك مش صحيح'; end if;
  if a.stage not in ('screening', 'interview') then raise exception 'مش محتاج تحجز ميعاد دلوقتي'; end if;
  if a.stage = 'interview' and a.interview_at < now() + interval '2 hours' then raise exception 'الإنترفيو قرب، لو محتاج تغيّره كلمنا على واتساب'; end if;
  if not exists (select 1 from interview_slots(p_token) s where s.slot = p_at) then raise exception 'الميعاد ده اتحجز أو مش متاح، اختار ميعاد تاني'; end if;
  rebook := a.stage = 'interview';
  update applicants set interview_at = p_at, stage = 'interview', reminded_at = null,
    old_event_id = case when rebook then calendar_event_id else null end,
    calendar_event_id = null, meet_link = null
  where id = a.id;
  perform hiring_event(a.id, case when rebook then 'hiring_rebooked' else 'hiring_booked' end);
  return public_applicant(p_token);
end $$;

-- n8n writes back the Google Meet link and calendar event
create or replace function set_interview_meet(p_applicant uuid, p_link text, p_event text)
returns void language plpgsql security definer set search_path = public as $$
begin
  update applicants set meet_link = nullif(p_link, ''), calendar_event_id = nullif(p_event, ''), old_event_id = null where id = p_applicant;
  perform hiring_event(p_applicant, 'hiring_meet_ready');
end $$;

-- every 10 minutes: remind the applicant and the interviewer an hour before
create or replace function remind_interviews()
returns int language plpgsql security definer set search_path = public as $$
declare a record; n int := 0;
begin
  for a in select id from applicants where stage = 'interview' and reminded_at is null
             and interview_at between now() + interval '45 minutes' and now() + interval '75 minutes'
  loop
    update applicants set reminded_at = now() where id = a.id;
    perform hiring_event(a.id, 'hiring_reminder');
    n := n + 1;
  end loop;
  return n;
end $$;
select cron.unschedule(jobid) from cron.job where jobname = 'qareeb-interview-reminders';
select cron.schedule('qareeb-interview-reminders', '*/10 * * * *', 'select public.remind_interviews();');

-- management: result of the interview
create or replace function decide_applicant(p_applicant uuid, p_pass boolean, p_note text default null, p_score smallint default null)
returns void language plpgsql security definer set search_path = public as $$
declare a applicants;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  select * into a from applicants where id = p_applicant for update;
  if a.id is null then raise exception 'مش موجود'; end if;
  if not p_pass and coalesce(trim(p_note), '') = '' then raise exception 'اكتب سبب الرفض (بيوصله برسالة محترمة)'; end if;
  update applicants set stage = case when p_pass then 'documents' else 'rejected' end::applicant_stage,
    notes = coalesce(nullif(trim(p_note), ''), notes), score = coalesce(p_score, score),
    reject_reason = case when p_pass then null else trim(p_note) end, decided_by = auth.uid(), decided_at = now()
  where id = p_applicant;
  if not p_pass then perform hiring_event(p_applicant, 'hiring_rejected', trim(p_note)); end if;
end $$;

-- management: invite someone straight to the interview step (screened by hand)
create or replace function move_applicant(p_applicant uuid, p_stage text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Only management'; end if;
  if p_stage not in ('screening', 'documents', 'rejected') then raise exception 'مرحلة مش معروفة'; end if;
  update applicants set stage = p_stage::applicant_stage, screen_note = case when p_stage = 'screening' then null else screen_note end where id = p_applicant;
  if p_stage = 'screening' then perform hiring_event(p_applicant, 'hiring_screened'); end if;
end $$;

-- once the nurse account exists (created by /api/admin/nurses), link it and keep the applicant's details
create or replace function link_applicant_nurse(p_applicant uuid, p_nurse uuid)
returns void language plpgsql security definer set search_path = public as $$
declare a applicants;
begin
  if not is_staff() and coalesce(auth.role(), '') <> 'service_role' then raise exception 'Only management'; end if;
  select * into a from applicants where id = p_applicant;
  update applicants set nurse_id = p_nurse, stage = 'documents' where id = p_applicant;
  update nurses set gender = coalesce(gender, a.gender), zone_ids = case when zone_ids = '{}' then a.zone_ids else zone_ids end,
                    notes = coalesce(notes, '') || case when a.experience_years is not null then 'خبرة ' || a.experience_years || ' سنة. ' else '' end
                            || case when array_length(a.skills, 1) > 0 then 'مهارات: ' || array_to_string(a.skills, '، ') else '' end
  where id = p_nurse;
  perform hiring_event(p_applicant, 'hiring_hired');
end $$;

-- ---------- papers: criminal record required, with a temporary waiver ----------
alter table nurses add column if not exists criminal_waived_until date;
alter table nurses add column if not exists contract_accepted_at timestamptz;
alter table nurses add column if not exists avatar_path text;

create or replace function submit_my_docs(p_license_number text, p_license_expires_on date)
returns void language plpgsql security definer set search_path = public as $$
declare nid uuid := current_nurse_id(); kinds text[]; n nurses;
begin
  if nid is null then raise exception 'الحساب ده مش حساب ممرض'; end if;
  select * into n from nurses where id = nid;
  select array_agg(distinct kind) into kinds from nurse_documents where nurse_id = nid;
  if not (coalesce(kinds, '{}') @> array['syndicate_card', 'national_id']) then
    raise exception 'ارفع صورة كارنيه النقابة والبطاقة الأول';
  end if;
  if not ('criminal_record' = any(coalesce(kinds, '{}'))) and coalesce(n.criminal_waived_until, current_date - 1) < current_date then
    raise exception 'ارفع الفيش والتشبيه. لو لسه بتطلعه كلم الإدارة';
  end if;
  if n.category <> 'aide' and coalesce(trim(p_license_number), '') = '' then raise exception 'اكتب رقم ترخيص مزاولة المهنة'; end if;
  if p_license_expires_on is not null and p_license_expires_on < current_date then raise exception 'الترخيص ده منتهي'; end if;
  update nurses set license_number = nullif(trim(p_license_number), ''), license_expires_on = p_license_expires_on,
                    docs_status = 'pending', docs_note = null
  where id = nid and docs_status <> 'approved';
end $$;

-- management lets a nurse work while the criminal record is being issued (logged)
create or replace function waive_criminal_record(p_nurse uuid, p_days int default 30)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Only management'; end if;
  update nurses set criminal_waived_until = current_date + greatest(least(p_days, 60), 1) where id = p_nurse;
end $$;

-- the nurse accepts the freelance contract in the app
create or replace function accept_contract()
returns void language plpgsql security definer set search_path = public as $$
declare nid uuid := current_nurse_id();
begin
  if nid is null then raise exception 'الحساب ده مش حساب ممرض'; end if;
  update nurses set contract_accepted_at = coalesce(contract_accepted_at, now()) where id = nid;
end $$;

-- approving papers turns the applicant into "accepted"
create or replace function applicant_on_docs() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.docs_status = 'approved' and old.docs_status is distinct from 'approved' then
    update applicants set stage = 'accepted' where nurse_id = new.id and stage = 'documents';
  end if;
  return new;
end $$;
drop trigger if exists nurses_applicant_accept on nurses;
create trigger nurses_applicant_accept after update of docs_status on nurses for each row execute function applicant_on_docs();

-- no requests before the contract is accepted (nurses already working are treated as accepted)
update nurses set contract_accepted_at = coalesce(contract_accepted_at, now()) where status = 'approved' and docs_status = 'approved';
create or replace function offers_need_contract() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from nurses where id = new.nurse_id and contract_accepted_at is null) then
    raise exception 'الممرض ده لسه ماوافقش على عقد العمل الحر في التطبيق';
  end if;
  return new;
end $$;
drop trigger if exists offers_contract on offers;
create trigger offers_contract before insert on offers for each row execute function offers_need_contract();

-- ---------- points page and leaderboard ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
drop policy if exists "avatars own write" on storage.objects;
create policy "avatars own write" on storage.objects for insert
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars own update" on storage.objects;
create policy "avatars own update" on storage.objects for update
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars read" on storage.objects;
create policy "avatars read" on storage.objects for select using (bucket_id = 'avatars');

create or replace function set_my_avatar(p_path text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if current_nurse_id() is null then raise exception 'الحساب ده مش حساب ممرض'; end if;
  if p_path is not null and split_part(p_path, '/', 1) <> auth.uid()::text then raise exception 'مسار مش صحيح'; end if;
  update nurses set avatar_path = p_path where id = current_nurse_id();
end $$;

-- ranking of every working nurse; p_period 'month' (completed visits this month) or 'all'
create or replace function leaderboard(p_period text default 'month')
returns table (rank int, nurse_id uuid, name text, avatar_path text, visits int, points int, rating numeric, is_me boolean)
language sql stable security definer set search_path = public as $$
  with m as (select date_trunc('month', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo' as since),
  agg as (
    select n.id, n.full_name, n.avatar_path, n.points, n.rating_avg,
           count(v.id) filter (where v.status = 'completed' and (p_period = 'all' or v.starts_at >= (select since from m)))::int as visits
    from nurses n left join visits v on v.nurse_id = n.id
    where n.status = 'approved'
    group by n.id
  )
  select (rank() over (order by visits desc, points desc))::int as rk, id,
         split_part(full_name, ' ', 1) || coalesce(' ' || nullif(left(split_part(full_name, ' ', 2), 1), '') || '.', '') as nm,
         avatar_path, visits, points, rating_avg, id = current_nurse_id()
  from agg
  order by rk, nm
$$;

create or replace function my_points_history()
returns table (reason text, points int, created_at timestamptz, request_code int)
language sql stable security definer set search_path = public as $$
  select l.reason, l.points, l.created_at, r.code
  from points_ledger l left join visits v on v.id = l.visit_id left join requests r on r.id = v.request_id
  where l.nurse_id = current_nurse_id()
  order by l.created_at desc limit 50
$$;

-- ---------- grants ----------
revoke all on function public_apply(text, text, text, text, boolean, boolean, smallint, text[], smallint[], text, text, text, text, boolean) from public;
grant execute on function public_apply(text, text, text, text, boolean, boolean, smallint, text[], smallint[], text, text, text, text, boolean) to anon, authenticated, service_role;
grant execute on function interview_slots(uuid), public_applicant(uuid), book_interview(uuid, timestamptz) to anon, authenticated, service_role;
revoke all on function set_interview_meet(uuid, text, text) from public, anon, authenticated;
grant execute on function set_interview_meet(uuid, text, text) to service_role;
revoke all on function hiring_event(uuid, text, text), remind_interviews() from public, anon, authenticated;
revoke all on function decide_applicant(uuid, boolean, text, smallint), move_applicant(uuid, text), link_applicant_nurse(uuid, uuid), waive_criminal_record(uuid, int) from public, anon;
grant execute on function decide_applicant(uuid, boolean, text, smallint), move_applicant(uuid, text), link_applicant_nurse(uuid, uuid), waive_criminal_record(uuid, int) to authenticated, service_role;
revoke all on function accept_contract(), set_my_avatar(text), leaderboard(text), my_points_history() from public, anon;
grant execute on function accept_contract(), set_my_avatar(text), leaderboard(text), my_points_history() to authenticated;
