-- 人员电话统一为国际格式：本地号码补 +855 并去掉拨号前缀 0
UPDATE engineers
SET phone = CONCAT('+855', REGEXP_REPLACE(phone, '^0+', ''))
WHERE phone IS NOT NULL AND phone <> '' AND phone NOT LIKE '+%';

UPDATE crews
SET phone = CONCAT('+855', REGEXP_REPLACE(phone, '^0+', ''))
WHERE phone IS NOT NULL AND phone <> '' AND phone NOT LIKE '+%';
