-- =========================================================
-- 003: launch prices (all zones), from a Cairo market scan (Dec 2026)
-- Nurse share: 75% on quick visits, 80% on 12/24-hour shifts.
-- Quick visits keep 25% because coordination costs the same per order
-- whatever the price; shifts are bigger tickets so the company keeps 20%.
-- A partner's commission (e.g. 5%) comes out of the company's share.
-- urgent_markup: urgent / night quick visits +30% (market adds 100-200 EGP).
-- To change a price later: insert a new row with a later valid_from.
-- =========================================================
insert into price_rules (service_id, zone_id, base_price, hour_fee, discount, nurse_share, urgent_markup)
select s.id, null, p.price, 0, 0, p.share, p.urgent
from (values
  ('حقن ومحاليل',          300::numeric, 0.75::numeric, 0.30::numeric),
  ('تركيب كانيولا',        340,          0.75,          0.30),
  ('غيار جروح',            260,          0.75,          0.30),
  ('قسطرة',                400,          0.75,          0.30),
  ('قياس سكر وضغط',        160,          0.75,          0.30),
  ('شيفت تمريض 12 ساعة',   750,          0.80,          0),
  ('شيفت تمريض 24 ساعة',   1300,         0.80,          0),
  ('رعاية مسنين 12 ساعة',  550,          0.80,          0),
  ('رعاية مسنين 24 ساعة',  950,          0.80,          0)
) as p(name_ar, price, share, urgent)
join services s on s.name_ar = p.name_ar
where not exists (select 1 from price_rules pr where pr.service_id = s.id);

-- Keep at least a 15% margin check in line with the new split
update settings set value = '0.15' where key = 'min_company_margin';
