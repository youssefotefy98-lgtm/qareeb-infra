-- Services the company does not offer: home sample collection, mother and newborn care, pressure and sugar checks.
-- Switched off, not deleted, so past requests keep their service. Customers, the bot and new requests only read active ones.
update packages set active = false
 where active and service_id in (select id from services
   where name_ar in ('سحب عينة تحاليل في البيت', 'رعاية الأم والمولود بعد الولادة', 'متابعة ضغط وسكر وعلامات حيوية'));
update services set active = false
 where name_ar in ('سحب عينة تحاليل في البيت', 'رعاية الأم والمولود بعد الولادة', 'متابعة ضغط وسكر وعلامات حيوية');
