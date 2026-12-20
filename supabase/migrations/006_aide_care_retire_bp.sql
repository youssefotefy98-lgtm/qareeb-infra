-- =========================================================
-- 006: service list changes (owner decision, 20 Dec 2026)
-- - "قياس سكر وضغط" retired: hidden from booking, kept for history.
-- - New quick service: nursing aide personal-care visit (2 hours),
--   priced under the other quick visits, 75% to the aide.
-- Quick-visit prices and tax were set in 004/005 and are not changed here.
-- =========================================================
update services set active = false where name_ar = 'قياس سكر وضغط';

insert into services (name_ar, kind, category, hours, report_form)
values ('مساعد تمريض (كير للمريض)', 'quick', 'aide', 2, 'elderly')
on conflict (name_ar, category) do update set active = true;

insert into price_rules (service_id, zone_id, base_price, hour_fee, discount, nurse_share, urgent_markup)
select s.id, null, 350, 0, 0, 0.75, 0.30
from services s
where s.name_ar = 'مساعد تمريض (كير للمريض)'
  and not exists (select 1 from price_rules pr where pr.service_id = s.id);
