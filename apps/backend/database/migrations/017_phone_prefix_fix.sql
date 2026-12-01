-- 修正历史数据中“+8550...”形式（区号后又带拨号前缀 0）的号码
UPDATE stores
SET phone = CONCAT('+855', REGEXP_REPLACE(SUBSTRING(phone, 5), '^0+', ''))
WHERE phone LIKE '+8550%';

UPDATE suppliers
SET phone = CONCAT('+855', REGEXP_REPLACE(SUBSTRING(phone, 5), '^0+', ''))
WHERE phone LIKE '+8550%';

UPDATE suppliers
SET service_phone = CONCAT('+855', REGEXP_REPLACE(SUBSTRING(service_phone, 5), '^0+', ''))
WHERE service_phone LIKE '+8550%';

UPDATE engineers
SET phone = CONCAT('+855', REGEXP_REPLACE(SUBSTRING(phone, 5), '^0+', ''))
WHERE phone LIKE '+8550%';

UPDATE crews
SET phone = CONCAT('+855', REGEXP_REPLACE(SUBSTRING(phone, 5), '^0+', ''))
WHERE phone LIKE '+8550%';
