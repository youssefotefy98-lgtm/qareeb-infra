-- =========================================================
-- 004: no tax at launch
-- Prices shown to customers are final. To add tax later, change the one
-- setting below (e.g. '0.14'); new requests pick it up, old ones keep theirs.
-- =========================================================
update settings set value = '0' where key = 'tax_rate';
