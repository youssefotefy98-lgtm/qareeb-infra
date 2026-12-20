-- =========================================================
-- 005: no tax at launch; quick visits priced just under 7keema (~450 for a
-- one-hour quick visit), still 75% to the nurse.
-- Tax stays a setting: to add it later, set settings.tax_rate (e.g. '0.14')
-- and every new request is priced with it automatically.
-- =========================================================
update settings set value = '0' where key = 'tax_rate';

-- Newest rule wins when two start on the same day (id as tie-break)
create or replace function quote_price(p_service smallint, p_zone smallint, p_partner uuid default null, p_urgent boolean default false, p_on date default current_date)
returns table (subtotal numeric, nurse_amount numeric, partner_amount numeric, company_amount numeric, total numeric)
language plpgsql stable as $$
declare
  r price_rules;  s services;  z_fee numeric := 0;  rate numeric := 0;  tax numeric;
begin
  select * into s from services where id = p_service;
  select * into r from price_rules
    where service_id = p_service and (zone_id = p_zone or zone_id is null) and valid_from <= p_on
    order by (zone_id is not null) desc, valid_from desc, id desc limit 1;
  if r.id is null then raise exception 'No price rule for service %', p_service; end if;
  select coalesce(zone_fee, 0) into z_fee from zones where id = p_zone;
  if p_partner is not null then select commission_rate into rate from partners where id = p_partner; end if;
  select (value #>> '{}')::numeric into tax from settings where key = 'tax_rate';

  subtotal       := round((r.base_price + r.hour_fee * s.hours + coalesce(z_fee, 0)) * (1 - r.discount) * (1 + case when p_urgent then r.urgent_markup else 0 end), 2);
  nurse_amount   := round(subtotal * r.nurse_share, 2);
  partner_amount := round(subtotal * coalesce(rate, 0), 2);
  company_amount := subtotal - nurse_amount - partner_amount;
  total          := round(subtotal * (1 + coalesce(tax, 0)), 2);
  return next;
end $$;

update price_rules pr set base_price = p.price
from (values
  ('حقن ومحاليل',     400::numeric),
  ('تركيب كانيولا',   420),
  ('غيار جروح',       380),
  ('قسطرة',           440),
  ('قياس سكر وضغط',   240)
) as p(name_ar, price), services s
where s.name_ar = p.name_ar and pr.service_id = s.id and pr.zone_id is null;
