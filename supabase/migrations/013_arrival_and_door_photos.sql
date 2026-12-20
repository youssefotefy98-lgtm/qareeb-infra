-- =========================================================
-- 013: arrival check that works with typed addresses + door photos (20 Dec 2026)
-- - Addresses typed by management have no map point. Before, that made
--   "arrived" fail even with GPS. Now the first GPS arrival at an address
--   saves its map point on the patient, so later visits are checked against it.
-- - Nurse-facing errors are in Arabic.
-- - Private storage bucket "visit-photos": a nurse uploads into her own folder;
--   management can read all. Used for the door photo when GPS is off.
-- =========================================================

create or replace function nurse_step(p_visit uuid, p_step visit_event_type, p_lat double precision default null, p_lng double precision default null, p_photo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v visits; pt patients; meters numeric; limit_m numeric; next_status visit_status; late int;
begin
  select * into v from visits where id = p_visit;
  if v.nurse_id is distinct from current_nurse_id() then raise exception 'الزيارة دي مش بتاعتك'; end if;
  next_status := case p_step when 'on_the_way' then 'on_the_way' when 'arrived' then 'arrived' when 'started' then 'started' else null end;
  if next_status is null then raise exception 'خطوة مش معروفة'; end if;
  if (p_step = 'on_the_way' and v.status not in ('confirmed', 'scheduled'))
     or (p_step = 'arrived' and v.status <> 'on_the_way')
     or (p_step = 'started' and v.status <> 'arrived') then
    raise exception 'الخطوة دي مش في ترتيبها (الزيارة دلوقتي: %)', v.status;
  end if;
  if p_photo is not null and p_photo not like (auth.uid()::text || '/%') then
    raise exception 'صورة مش صحيحة';
  end if;

  if p_step = 'arrived' then
    select p.* into pt from patients p join requests r on r.patient_id = p.id where r.id = v.request_id;
    limit_m := coalesce((select (value #>> '{}')::numeric from settings where key = 'geofence_meters'), 200);
    if p_lat is null and p_photo is null then
      raise exception 'محتاجين مكانك أو صورة الباب عشان نسجل الوصول';
    end if;
    if p_lat is not null and pt.lat is not null then
      meters := 111000.0 * sqrt(power(p_lat - pt.lat, 2) + power((p_lng - pt.lng) * cos(radians(pt.lat)), 2));
      if meters > limit_m and p_photo is null then
        raise exception 'انت على بعد % متر من العنوان', round(meters);
      end if;
    elsif p_lat is not null and pt.lat is null then
      update patients set lat = p_lat, lng = p_lng where id = pt.id;   -- learn the address location
    end if;
    late := greatest(0, extract(epoch from (now() - v.starts_at)) / 60)::int;
    update visits set late_minutes = nullif(late, 0) where id = p_visit;
  end if;

  update visits set status = next_status where id = p_visit;
  update requests set status = 'in_progress' where id = v.request_id and status = 'confirmed';
  insert into visit_events (visit_id, request_id, type, actor_id, lat, lng, photo_path)
    values (p_visit, v.request_id, p_step, auth.uid(), p_lat, p_lng, p_photo);
end $$;

-- Door photos and later report photos (private)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('visit-photos', 'visit-photos', false, 8388608, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
on conflict (id) do nothing;

drop policy if exists "qareeb nurse uploads own photos" on storage.objects;
create policy "qareeb nurse uploads own photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'visit-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "qareeb nurse reads own photos" on storage.objects;
create policy "qareeb nurse reads own photos" on storage.objects for select to authenticated
  using (bucket_id = 'visit-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "qareeb staff reads photos" on storage.objects;
create policy "qareeb staff reads photos" on storage.objects for select to authenticated
  using (bucket_id = 'visit-photos' and public.is_staff());
