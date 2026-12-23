-- Fixes found by the automated test suite (tests/run.sh).

-- 1. A nurse who taps "claim" twice used to be accepted again and management was notified twice.
--    The nurse-facing message also said "إنت عنده" (wrong person); it now says "عندك".
create or replace function claim_shift(p_visit uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := current_nurse_id(); v visits; r requests; busy text;
begin
  if me is null then raise exception 'Nurses only'; end if;
  select * into v from visits where id = p_visit for update;
  if v.id is null or v.nurse_id is not null or v.open_since is null then raise exception 'الشيفت ده اتاخد خلاص'; end if;
  if exists (select 1 from shift_claims where visit_id = p_visit and nurse_id = me and status = 'pending') then
    raise exception 'إنت مسجّل على الشيفت ده بالفعل، استنى رد الإدارة';
  end if;
  select * into r from requests where id = v.request_id;
  if not nurse_can_take(me, r.service_id) then raise exception 'الشيفت ده مش مناسب لحسابك'; end if;
  busy := nurse_busy(me, v.starts_at, v.ends_at);
  if busy is not null then raise exception 'مش هينفع: %', replace(busy, 'عنده', 'عندك'); end if;
  insert into shift_claims (visit_id, nurse_id) values (p_visit, me)
    on conflict (visit_id, nurse_id) do update set status = 'pending', created_at = now();
  insert into visit_events (visit_id, request_id, type, target_nurse, note)
  values (v.id, r.id, 'shift_claimed', me, sessions_text(array[v.id]));
end $$;

-- 2. Nursing aides could never send their papers: everyone was asked for a nursing-syndicate card.
--    Aides need the national ID (and the criminal record); nurses also need the syndicate card and a license number.
create or replace function submit_my_docs(p_license_number text, p_license_expires_on date)
returns void language plpgsql security definer set search_path = public as $$
declare nid uuid := current_nurse_id(); kinds text[]; n nurses;
begin
  if nid is null then raise exception 'الحساب ده مش حساب ممرض'; end if;
  select * into n from nurses where id = nid;
  select array_agg(distinct kind) into kinds from nurse_documents where nurse_id = nid;
  if not ('national_id' = any(coalesce(kinds, '{}'))) then raise exception 'ارفع صورة البطاقة الأول (الوش والضهر)'; end if;
  if n.category <> 'aide' and not ('syndicate_card' = any(coalesce(kinds, '{}'))) then raise exception 'ارفع صورة كارنيه النقابة'; end if;
  if not ('criminal_record' = any(coalesce(kinds, '{}'))) and coalesce(n.criminal_waived_until, current_date - 1) < current_date then
    raise exception 'ارفع الفيش والتشبيه. لو لسه بتطلعه كلم الإدارة';
  end if;
  if n.category <> 'aide' and coalesce(trim(p_license_number), '') = '' then raise exception 'اكتب رقم ترخيص مزاولة المهنة'; end if;
  if p_license_expires_on is not null and p_license_expires_on < current_date then raise exception 'الترخيص ده منتهي'; end if;
  update nurses set license_number = nullif(trim(p_license_number), ''), license_expires_on = p_license_expires_on,
                    docs_status = 'pending', docs_note = null
  where id = nid and docs_status <> 'approved';
end $$;
