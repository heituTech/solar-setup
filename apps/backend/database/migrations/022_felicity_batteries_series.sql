-- Felicity 电池系列（依据官方规格书录入）
-- 供应商：广州菲利斯 Felicity Solar（SUP0102）
-- 型号查重：FLA48350TG2 已存在（PRD0110），本迁移跳过，不重复录入
-- 编码按当前最大产品编号自动顺延

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity FLA48300TG2 储能电池 15kWh',
  'Felicity FLA48300TG2 LiFePO4 Battery 15kWh',
  'ថ្មផ្ទុកថាមពល Felicity FLA48300TG2 15kWh',
  'battery', 'material', 'Felicity', 'FLA48300TG2',
  '15kWh 磷酸铁锂 / 51.2V / 160A / 6000次循环 / IP21',
  '{"capacity_kwh":15,"voltage":51.2,"cycles":6000,"battery_type":"磷酸铁锂 LiFePO4","operating_voltage":"44.8-57.6V","max_current_a":160,"peak_current_a":230,"max_power_w":8000,"dod":"≥95%","scalability":"最多 15 台并联（225kWh）","communication":"RS485 / CAN","protection_level":"IP21","charge_temp":"0~55°C","discharge_temp":"-20~55°C","display":"LCD+LED","installation":"落地安装","protection":"内置智能 BMS、断路器、熔断器","warranty_years":7,"net_weight_kg":118.5,"gross_weight_kg":140.5,"dimensions":"435×880×247mm","package_dimension":"960×555×450mm","charge_voltage":"57.6V","float_voltage":"57.6V","cut_off_voltage":"48V"}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE model = 'FLA48300TG2');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity FLA48100 储能电池 5.12kWh',
  'Felicity FLA48100 LiFePO4 Battery 5.12kWh',
  'ថ្មផ្ទុកថាមពល Felicity FLA48100 5.12kWh',
  'battery', 'material', 'Felicity', 'FLA48100',
  '5.12kWh 磷酸铁锂 / 51.2V / 150A / 6000次循环 / IP21',
  '{"capacity_kwh":5.12,"voltage":51.2,"cycles":6000,"battery_type":"磷酸铁锂 LiFePO4","operating_voltage":"44.8-57.6V","max_current_a":150,"peak_current_a":150,"max_power_w":7500,"dod":"≥95%","scalability":"最多 15 台并联（76.8kWh）","communication":"RS485 / CAN","protection_level":"IP21","charge_temp":"0~55°C","discharge_temp":"-20~55°C","display":"LCD+LED","installation":"壁挂 / 落地安装","protection":"内置智能 BMS、断路器、熔断器","warranty_years":7,"net_weight_kg":48,"gross_weight_kg":55,"dimensions":"663×400×178mm","package_dimension":"782×522×262mm","charge_voltage":"57.6V","float_voltage":"57.6V","cut_off_voltage":"48V"}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE model = 'FLA48100');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity FLA24200WG2 储能电池 5kWh',
  'Felicity FLA24200WG2 LiFePO4 Battery 5kWh',
  'ថ្មផ្ទុកថាមពល Felicity FLA24200WG2 5kWh',
  'battery', 'material', 'Felicity', 'FLA24200WG2',
  '5kWh 磷酸铁锂 / 25.6V / 150A / 6000次循环 / IP21',
  '{"capacity_kwh":5,"voltage":25.6,"cycles":6000,"battery_type":"磷酸铁锂 LiFePO4","operating_voltage":"22.4-28.8V","max_current_a":150,"peak_current_a":200,"max_power_w":3840,"dod":"≥95%","scalability":"最多 15 台并联（75kWh）","communication":"RS485 / CAN","protection_level":"IP21","charge_temp":"0~55°C","discharge_temp":"-20~55°C","display":"LCD+LED","installation":"壁挂 / 落地安装","protection":"内置智能 BMS、断路器、熔断器","warranty_years":7,"net_weight_kg":37,"gross_weight_kg":42,"dimensions":"445×433×194mm","package_dimension":"555×547×262mm","charge_voltage":"28.8V","float_voltage":"28.8V","cut_off_voltage":"24V"}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE model = 'FLA24200WG2');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity FLA12100 储能电池 1.28kWh',
  'Felicity FLA12100 LiFePO4 Battery 1.28kWh',
  'ថ្មផ្ទុកថាមពល Felicity FLA12100 1.28kWh',
  'battery', 'material', 'Felicity', 'FLA12100',
  '1.28kWh 磷酸铁锂 / 12.8V / 150A / 6000次循环 / IP21',
  '{"capacity_kwh":1.28,"voltage":12.8,"cycles":6000,"battery_type":"磷酸铁锂 LiFePO4","operating_voltage":"11.2-14.4V","max_current_a":150,"peak_current_a":150,"max_power_w":1875,"dod":"≥95%","scalability":"最多 16 台并联（20.48kWh）","communication":"RS485 / CAN","protection_level":"IP21","charge_temp":"0~55°C","discharge_temp":"-20~55°C","display":"LED","installation":"落地安装","protection":"内置智能 BMS、熔断器","warranty_years":5,"net_weight_kg":10,"gross_weight_kg":12,"dimensions":"295×201×199mm","package_dimension":"357×263×261mm","charge_voltage":"14.4V","float_voltage":"14.4V","cut_off_voltage":"12V"}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE model = 'FLA12100');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity FLH48100UG2 高压储能系统（5.12kWh/模块）',
  'Felicity FLH48100UG2 High-voltage Battery System (5.12kWh/module)',
  'ប្រព័ន្ធថ្មវ៉ុលខ្ពស់ Felicity FLH48100UG2 (5.12kWh/ម៉ូឌុល)',
  'battery', 'material', 'Felicity', 'FLH48100UG2',
  '51.2V/100Ah 模块，5–16 模块高压系统（25.6–81.92kWh）/ 6000次循环 / IP20',
  '{"capacity_kwh":5.12,"voltage":51.2,"cycles":6000,"battery_type":"磷酸铁锂 LiFePO4","operating_voltage":"模块 51.2V；系统 256–819.2V（5–16 模块）","max_current_a":100,"peak_current_a":100,"max_power_w":81920,"dod":"≥90%","scalability":"5–16 个电池模块并联（25.6–81.92kWh）","communication":"RS485 / CAN","protection_level":"IP20","charge_temp":"0~55°C","discharge_temp":"-20~55°C","display":"LED+LCD","installation":"机架安装","protection":"内置智能 BMS、断路器、熔断器","warranty_years":10,"net_weight_kg":41.3,"gross_weight_kg":45,"dimensions":"482.6×565×133mm（电池模块）","package_dimension":"687×562×250mm（电池模块）","charge_voltage":"单模块 57.6V（按模块数累加）","float_voltage":"单模块 57.6V（按模块数累加）","cut_off_voltage":"单模块 48V"}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE model = 'FLH48100UG2');

-- 校准产品编码序号
INSERT INTO sys_sequences (name, period, seq_value)
SELECT 'product', 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) FROM products
ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value));
