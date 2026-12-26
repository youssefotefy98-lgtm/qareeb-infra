-- Two made-up pharmacies, so management can try the supplies journey before the first agreement is signed.
-- Their phone is management's own number (the owner's first), and the system refuses to go on for real customers while one of them takes orders.
insert into partners (kind, name, code, phone, supplies_active, supply_discount, customer_discount, delivery_fee, delivery_minutes, districts)
select 'pharmacy', x.name, x.code, (select phone from profiles where role in ('admin', 'ops') and phone is not null order by is_owner desc, created_at limit 1), true, x.supply, x.customer, x.fee, x.minutes,
  array['مدينة نصر', 'مصر الجديدة', 'النزهة', 'التجمع الخامس', 'التجمع الأول', 'الرحاب', 'مدينتي', 'الشروق', 'بدر', 'العبور',
        'المعادي', 'زهراء المعادي', 'حلوان', 'المقطم', 'وسط البلد', 'الزمالك', 'جاردن سيتي', 'شبرا', 'عين شمس', 'المطرية',
        'الزيتون', 'حدائق القبة', 'السلام', 'المرج', 'القاهرة الجديدة', 'مدينة المستقبل',
        'الدقي', 'المهندسين', 'العجوزة', 'الهرم', 'فيصل', 'إمبابة', 'بولاق الدكرور', 'الشيخ زايد', '6 أكتوبر', 'حدائق الأهرام',
        'المنيل', 'الجيزة', 'العمرانية', 'الوراق', 'المنيب']
from (values ('صيدلية تجريبية 1', 'TRIAL-PH1', 0.15, 0.10, 20, 45), ('صيدلية تجريبية 2', 'TRIAL-PH2', 0.12, 0.08, 0, 60)) x(name, code, supply, customer, fee, minutes)
on conflict (code) do nothing;

-- made-up prices, not a price study: the second pharmacy is a little dearer
insert into pharmacy_prices (pharmacy_id, item_id, price)
select p.id, i.id, x.price + case p.code when 'TRIAL-PH2' then 5 else 0 end
from (values ('شاش معقم', 25), ('قطن طبي', 40), ('بلاستر طبي', 30), ('غيار لاصق معقم', 15), ('رباط ضاغط', 35), ('جوانتي كشف', 110), ('جوانتي معقم', 20), ('كمامات', 60),
  ('مسحات كحول', 50), ('سرنجة 3 سم', 5), ('سرنجة 5 سم', 5), ('سرنجة 10 سم', 10), ('شرايط قياس السكر', 300), ('شكاكات سكر', 80), ('حفاضات كبار', 250), ('مفرش سرير طبي', 180)) x(name, price)
join supply_items i on i.name_ar = x.name
cross join partners p where p.code in ('TRIAL-PH1', 'TRIAL-PH2')
on conflict do nothing;

create or replace function set_supplies_mode(p_mode text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'تشغيل سيستم المستلزمات للمدير بس'; end if;
  if p_mode is null or p_mode not in ('off', 'trial', 'on') then raise exception 'اختيار مش صحيح'; end if;
  if p_mode = 'on' and exists (select 1 from partners where code like 'TRIAL-%' and active and supplies_active) then
    raise exception 'اقفل الصيدليات التجريبية الأول: شيل علامة "بتستقبل طلبات مستلزمات" من عند كل واحدة';
  end if;
  update settings set value = to_jsonb(p_mode) where key = 'supplies_mode';
end $$;

-- seen in the log of the migration job: the trial needs a management account with a mobile number
do $$ begin raise notice 'supplies trial: % of 2 pharmacies have a phone, % management accounts have a mobile',
  (select count(*) from partners where code like 'TRIAL-%' and phone is not null), (select count(*) from profiles where role in ('admin', 'ops') and length(regexp_replace(phone, '\D', '', 'g')) >= 10); end $$;
