-- 逆变器与电池结构化字段、Product Name 规范化
-- 逆变器：rated_kw + inverter_type + ip_rating
-- 逆变器名称：Brand + Model + 额定输出功率 + 逆变器类型 + IP等级
-- 电池：voltage + capacity_kwh + protection_level/ip_rating
-- 电池名称：Brand + Model + 电压 + 容量 + IP等级
-- inverter_type：off_grid=离网，hybrid=混网，on_grid=并网（保留华为/阳光真实类型）
-- IVAM 属 Eco Hybrid，修正旧 Off-Grid 名称；Techfine QA 官方属 Hybrid
-- IVEM IP21 来自 2026.12 Felicity 价格表；Techfine 官方资料未标 IP，明确记为 unspecified，不猜测

DROP TEMPORARY TABLE IF EXISTS tmp_inverter_spec_087;
CREATE TEMPORARY TABLE tmp_inverter_spec_087 (
  brand VARCHAR(100) NOT NULL,
  model VARCHAR(100) NOT NULL,
  rated_kw DECIMAL(10,2) NOT NULL,
  inverter_type VARCHAR(20) NOT NULL,
  ip_rating VARCHAR(32) NOT NULL,
  PRIMARY KEY (brand, model)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO tmp_inverter_spec_087 (brand, model, rated_kw, inverter_type, ip_rating) VALUES
  ('Felicity', 'IVAM6048P1G1', 6, 'hybrid', 'IP65'),
  ('Felicity', 'IVAM8048P1G1', 8, 'hybrid', 'IP65'),
  ('Felicity', 'IVAM12048P1G1', 12, 'hybrid', 'IP65'),
  ('Felicity', 'IVEM4024-II', 4, 'off_grid', 'IP21'),
  ('Felicity', 'IVEM8048-II', 8, 'off_grid', 'IP21'),
  ('Felicity', 'IVEM12048-II', 12, 'off_grid', 'IP21'),
  ('Felicity', 'IVGM5KLP2G1', 5, 'hybrid', 'IP65'),
  ('Felicity', 'IVGM6KLP2G1', 6, 'hybrid', 'IP65'),
  ('Felicity', 'IVGM7K6LP2G1', 7.6, 'hybrid', 'IP65'),
  ('Felicity', 'IVGM8KLP2G1', 8, 'hybrid', 'IP65'),
  ('Felicity', 'IVGM25KHP3G2', 25, 'hybrid', 'IP65'),
  ('Felicity', 'IVGM29KHP3G2', 29.9, 'hybrid', 'IP65'),
  ('Felicity', 'IVGM30KHP3G2', 30, 'hybrid', 'IP65'),
  ('Felicity', 'IVGM40KHP3G2', 40, 'hybrid', 'IP65'),
  ('Felicity', 'IVGM50KHP3G2', 50, 'hybrid', 'IP65'),
  ('Felicity', 'IVGM75KHP3G1', 75, 'hybrid', 'IP66'),
  ('Felicity', 'IVGM80KHP3G1', 80, 'hybrid', 'IP66'),
  ('Felicity', 'IVGM100KHP3G1', 100, 'hybrid', 'IP66'),
  ('Felicity', 'IVGM125KHP3G1', 125, 'hybrid', 'IP66'),
  ('Techfine', '2012MH', 1.6, 'hybrid', 'unspecified'),
  ('Techfine', '3624MH', 3.6, 'hybrid', 'unspecified'),
  ('Techfine', '6248MH', 6.2, 'hybrid', 'unspecified'),
  ('Techfine', '12048MH', 11, 'hybrid', 'unspecified'),
  ('华为', 'SUN2000-10KTL', 10, 'on_grid', 'IP65'),
  ('阳光电源', 'SG20RT', 20, 'on_grid', 'IP65');

UPDATE products p
JOIN tmp_inverter_spec_087 t ON t.brand = p.brand AND t.model = p.model
SET p.spec_json = JSON_SET(
  COALESCE(p.spec_json, JSON_OBJECT()),
  '$.rated_kw', t.rated_kw,
  '$.inverter_type', t.inverter_type,
  '$.ip_rating', t.ip_rating
)
WHERE p.category = 'inverter';

UPDATE products p
JOIN tmp_inverter_spec_087 t ON t.brand = p.brand AND t.model = p.model
SET p.spec = REPLACE(p.spec, 'off-grid inverter', 'hybrid inverter')
WHERE p.category = 'inverter' AND t.inverter_type = 'hybrid';

UPDATE products p
JOIN tmp_inverter_spec_087 t ON t.brand = p.brand AND t.model = p.model
SET p.spec = CONCAT(p.spec, ' / ', t.ip_rating)
WHERE p.category = 'inverter'
  AND t.ip_rating <> 'unspecified'
  AND p.spec NOT LIKE CONCAT('%', t.ip_rating, '%');

UPDATE products p
JOIN tmp_inverter_spec_087 t ON t.brand = p.brand AND t.model = p.model
SET p.name = CONCAT(
  p.brand, ' ', p.model, ' ',
  TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM CAST(t.rated_kw AS CHAR))), 'kW ',
  CASE t.inverter_type WHEN 'off_grid' THEN 'Off-grid' WHEN 'hybrid' THEN 'Hybrid' ELSE 'On-grid' END,
  ' ', CASE WHEN t.ip_rating = 'unspecified' THEN 'IP unspecified' ELSE t.ip_rating END
)
WHERE p.category = 'inverter';

DROP TEMPORARY TABLE tmp_inverter_spec_087;

DROP TEMPORARY TABLE IF EXISTS tmp_battery_spec_087;
CREATE TEMPORARY TABLE tmp_battery_spec_087 (
  brand VARCHAR(100) NOT NULL,
  model VARCHAR(100) NOT NULL,
  voltage_v DECIMAL(10,2) NOT NULL,
  capacity_kwh DECIMAL(10,2) NOT NULL,
  ip_rating VARCHAR(32) NOT NULL,
  PRIMARY KEY (brand, model)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO tmp_battery_spec_087 (brand, model, voltage_v, capacity_kwh, ip_rating) VALUES
  ('Felicity', 'FLA12100', 12.8, 1.28, 'IP21'),
  ('Felicity', 'FLA24200WG2', 25.6, 5, 'IP21'),
  ('Felicity', 'FLA48100', 51.2, 5.12, 'IP21'),
  ('Felicity', 'FLA48200', 51.2, 10, 'IP21'),
  ('Felicity', 'FLA48300TG2', 51.2, 15, 'IP21'),
  ('Felicity', 'FLA48350TG2', 51.2, 17.5, 'IP21'),
  ('Felicity', 'FLH48100UG2', 51.2, 5.12, 'IP20'),
  ('派能', 'US5000', 48, 4.8, 'IP20');

UPDATE products p
JOIN tmp_battery_spec_087 t ON t.brand = p.brand AND t.model = p.model
SET p.spec_json = JSON_SET(
  COALESCE(p.spec_json, JSON_OBJECT()),
  '$.voltage', t.voltage_v,
  '$.capacity_kwh', t.capacity_kwh,
  '$.protection_level', t.ip_rating,
  '$.ip_rating', t.ip_rating
), p.name = CONCAT(
  p.brand, ' ', p.model, ' ',
  TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM CAST(t.voltage_v AS CHAR))), 'V ',
  TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM CAST(t.capacity_kwh AS CHAR))), 'kWh ',
  t.ip_rating
)
WHERE p.category = 'battery';

-- 派能 US5000 官方参数：48V、4800Wh、IP20
UPDATE products SET spec = '4.8 kWh LiFePO4 / 48 V / IP20'
WHERE category = 'battery' AND brand = '派能' AND model = 'US5000';

UPDATE products SET name_en = name WHERE category IN ('inverter', 'battery');

DROP TEMPORARY TABLE tmp_battery_spec_087;
