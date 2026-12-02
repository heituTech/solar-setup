-- 供应商目录（柬埔寨光伏市场常用供应商）
-- contact/phone 为销售联系人/电话；service_contact/service_phone 为售后联系人/电话
-- 幂等：按供应商编码去重

INSERT IGNORE INTO suppliers
  (code, name, contact, phone, email, service_contact, service_phone, address, status)
VALUES
  ('SUP0101', 'Kunlun New Energy', 'Hu Fei', '0718936298', NULL, 'Hu Fei', '0718936298',
   'Kunlun New Energy, Phnom Penh, Cambodia', 'active'),
  ('SUP0102', 'Felicity Solar', 'Alex Lee', '0715392202', NULL, 'Dai Longqian', '0713529845',
   'Felicity, Orkide, Street 2004, Phnom Penh, Cambodia', 'active'),
  ('SUP0103', 'Dahai Solar', 'Zhu Shanzhen', '070711346', NULL, 'Zhu Shanzhen', '070711346',
   'Dahai Solar, Street 92, Phnom Penh, Cambodia', 'active'),
  ('SUP0104', 'CECEP Solar', 'Sun Yanqin', NULL, NULL, NULL, NULL,
   'No.9 Beishan Road, Zhenjiang New District, Zhenjiang City, Jiangsu Province, P.R.China', 'active');

-- 校准供应商编码序号，避免后续界面新增时编码冲突
INSERT INTO sys_sequences (name, period, seq_value)
SELECT 'supplier', 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) FROM suppliers
ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value));
