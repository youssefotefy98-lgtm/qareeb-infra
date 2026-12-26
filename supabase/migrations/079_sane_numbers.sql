-- =========================================================
-- 079: a number that cannot be true is never saved
--
-- Wide limits on purpose: a pressure of 230/130 is saved (and alerts management when a doctor set the alert limits),
-- 600/300 is refused. The checks sit on the tables, so they hold for the website, the bot, the nurse's app and management alike.
-- Only a value being written is checked: old rows stay as they are and never block another change.
-- The readings, age and experience limits are also in app/lib/numbers.ts; tests/web/numbers.test.mjs compares the two.
-- =========================================================

-- stops with a message people can act on; an empty value is somebody else's question
create or replace function check_number(p_label text, p_value numeric, p_min numeric, p_max numeric, p_unit text default '') returns void
language plpgsql immutable set search_path = public as $$
begin
  if p_value not between p_min and p_max then
    raise exception '% % مش ممكن. المسموح من % لـ %', p_label, trim_scale(p_value) || p_unit, p_min, p_max || p_unit;
  end if;
end $$;

create or replace function check_vitals(v jsonb) returns void
language plpgsql immutable set search_path = public as $$
declare k record; t text; bp text[];
begin
  if jsonb_typeof(v) is distinct from 'object' then return; end if;
  t := regexp_replace(translate(coalesce(v ->> 'bp', ''), '٠١٢٣٤٥٦٧٨٩', '0123456789'), '\s', '', 'g');
  if t <> '' then
    bp := regexp_match(t, '^(\d{1,4})[/\\-](\d{1,4})$');
    if bp is null then raise exception 'الضغط "%" مش واضح. اكتبه بالشكل ده: 120/80', left(t, 20); end if;
    perform check_number('الضغط، الرقم الكبير', bp[1]::numeric, 40, 300);
    perform check_number('الضغط، الرقم الصغير', bp[2]::numeric, 20, 200);
    if bp[1]::int <= bp[2]::int then raise exception 'الضغط %/% مش ممكن. الرقم الكبير بيتكتب الأول، زي 120/80', bp[1], bp[2]; end if;
  end if;
  for k in select * from (values ('pulse', 'النبض', 20, 300), ('temp', 'الحرارة', 30, 44), ('sugar', 'السكر', 10, 1000), ('spo2', 'الأكسجين', 40, 100)) q(key, label, lo, hi) loop
    t := trim(translate(coalesce(v ->> k.key, ''), '٠١٢٣٤٥٦٧٨٩٫', '0123456789.'));
    if t = '' then continue; end if;
    if t !~ '^\d{1,6}(\.\d{1,4})?$' then raise exception '% "%" مش واضح. اكتبه رقم بس', k.label, left(t, 20); end if;
    perform check_number(k.label, t::numeric, k.lo, k.hi);
  end loop;
end $$;

-- One trigger function for every table: it looks at a column only when that column is being written with a new value.
create or replace function check_row_numbers() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  n jsonb := to_jsonb(new);
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}' end;
  today date := (now() at time zone 'Africa/Cairo')::date;
  x numeric; total numeric;
begin
  case tg_table_name
  when 'patients' then
    if n -> 'age' is distinct from o -> 'age' then perform check_number('السن', new.age, 0, 120); end if;

  when 'shift_reports' then
    if n -> 'vitals' is distinct from o -> 'vitals' then perform check_vitals(new.vitals); end if;

  when 'applicants' then
    if n -> 'experience_years' is distinct from o -> 'experience_years' then perform check_number('سنين الخبرة', new.experience_years, 0, 45); end if;

  when 'nurses' then
    if n -> 'license_expires_on' is distinct from o -> 'license_expires_on' and new.license_expires_on > today + 3660 then
      raise exception 'تاريخ انتهاء الترخيص % بعيد زيادة. راجع السنة', to_char(new.license_expires_on, 'YYYY-MM-DD');
    end if;
    if (n -> 'home_lat' is distinct from o -> 'home_lat' or n -> 'home_lng' is distinct from o -> 'home_lng') and (new.home_lat not between 21 and 32 or new.home_lng not between 24 and 37) then
      raise exception 'المكان ده برّه مصر. انسخ الرقمين من خرايط جوجل بنفس الترتيب';
    end if;

  when 'requests' then
    if n -> 'scheduled_at' is distinct from o -> 'scheduled_at' and new.scheduled_at not between now() - interval '1 year' and now() + interval '1 year' then
      raise exception 'الميعاد % بعيد زيادة. راجع السنة', to_char(new.scheduled_at at time zone 'Africa/Cairo', 'YYYY-MM-DD');
    end if;
    if n -> 'total' is distinct from o -> 'total' then perform check_number('السعر', new.total, 0, 20000 * greatest(coalesce(new.sessions, 1), 1)); end if;

  when 'payments' then
    -- a customer can send more than was asked, but not ten times the price
    if n -> 'amount' is distinct from o -> 'amount' then
      select r.total into total from requests r where r.id = new.request_id;
      if new.amount > greatest(coalesce(total, 0) * 2, 1000) then
        raise exception 'المبلغ % ج أكبر بكتير من سعر الطلب (% ج). راجع الرقم', trim_scale(new.amount), trim_scale(coalesce(total, 0));
      end if;
    end if;

  when 'price_rules' then
    if n -> 'base_price' is distinct from o -> 'base_price' then perform check_number('السعر', new.base_price, 1, 20000); end if;
    if n -> 'nurse_share' is distinct from o -> 'nurse_share' then perform check_number('نسبة الممرض', new.nurse_share * 100, 50, 95, '%'); end if;
    if n -> 'urgent_markup' is distinct from o -> 'urgent_markup' then perform check_number('زيادة العاجل', new.urgent_markup * 100, 0, 100, '%'); end if;

  when 'services' then
    if n -> 'deposit_amount' is distinct from o -> 'deposit_amount' then perform check_number('العربون', new.deposit_amount, 0, 20000); end if;

  when 'partners' then
    if n -> 'commission_rate' is distinct from o -> 'commission_rate' then perform check_number('العمولة', new.commission_rate * 100, 0, 15, '%'); end if;
    if n -> 'delivery_fee' is distinct from o -> 'delivery_fee' then perform check_number('سعر التوصيل', new.delivery_fee, 0, 1000); end if;
    if (n -> 'lat' is distinct from o -> 'lat' or n -> 'lng' is distinct from o -> 'lng') and (new.lat not between 21 and 32 or new.lng not between 24 and 37) then
      raise exception 'المكان ده برّه مصر. انسخ الرقمين من خرايط جوجل بنفس الترتيب';
    end if;

  when 'pharmacy_prices' then
    if n -> 'price' is distinct from o -> 'price' then perform check_number('السعر', new.price, 0, 10000); end if;

  when 'promo_codes' then
    if n -> 'value' is distinct from o -> 'value' then
      perform check_number(case when new.kind = 'percent' then 'نسبة الخصم' else 'مبلغ الخصم' end, new.value, 1, case when new.kind = 'percent' then 50 else 1000 end, case when new.kind = 'percent' then '%' else '' end);
    end if;
    if n -> 'max_discount' is distinct from o -> 'max_discount' then perform check_number('أقصى خصم', new.max_discount, 1, 20000); end if;
    if n -> 'max_uses' is distinct from o -> 'max_uses' then perform check_number('عدد مرات الاستخدام', new.max_uses, 1, 100000); end if;

  when 'marketing_spend' then
    if n -> 'amount' is distinct from o -> 'amount' then perform check_number('المبلغ', new.amount, 0, 500000); end if;

  when 'settings' then
    if n -> 'value' is not distinct from o -> 'value' then return new; end if;
    if new.key in ('tax_rate', 'deposit_default', 'interview_minutes') then
      if jsonb_typeof(new.value) <> 'number' then raise exception 'القيمة دي لازم تبقى رقم'; end if;
      x := (new.value #>> '{}')::numeric;
      if new.key = 'tax_rate' then perform check_number('الضريبة', x * 100, 0, 30, '%');
      elsif new.key = 'deposit_default' then perform check_number('العربون', x, 0, 20000);
      else perform check_number('مدة الإنترفيو', x, 10, 60); end if;
    end if;
  else
    raise exception 'check_row_numbers: no rules for %', tg_table_name;
  end case;
  return new;
end $$;
revoke all on function check_number(text, numeric, numeric, numeric, text), check_vitals(jsonb), check_row_numbers() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['patients', 'shift_reports', 'applicants', 'nurses', 'requests', 'payments', 'price_rules', 'services',
                           'partners', 'pharmacy_prices', 'promo_codes', 'marketing_spend', 'settings'] loop
    execute format('drop trigger if exists zz_sane_numbers on %I', t);
    -- last of the "before" triggers, so it sees the values the others worked out (a request''s price)
    execute format('create trigger zz_sane_numbers before insert or update on %I for each row execute function check_row_numbers()', t);
  end loop;
end $$;
