-- 供应商电话统一为国际格式：本地号码补 +855 并去掉拨号前缀 0
UPDATE suppliers
SET phone = CONCAT('+855', REGEXP_REPLACE(phone, '^0+', ''))
WHERE phone IS NOT NULL AND phone <> '' AND phone NOT LIKE '+%';

UPDATE suppliers
SET service_phone = CONCAT('+855', REGEXP_REPLACE(service_phone, '^0+', ''))
WHERE service_phone IS NOT NULL AND service_phone <> '' AND service_phone NOT LIKE '+%';
