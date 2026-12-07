-- Felicity FLA48200 储能电池（10kWh）
-- 供应商：Felicity Solar（SUP0102）
-- 型号查重：FLA48200 不存在时才录入，可重复执行
-- 编码按当前最大产品编号自动顺延

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity FLA48200 LiFePO4 Battery 10kWh',
  'Felicity FLA48200 LiFePO4 Battery 10kWh',
  NULL,
  'battery', 'material', 'Felicity', 'FLA48200',
  '10 kWh LiFePO4 / 51.2 V / 150 A / 6000 cycles / IP21',
  '{"capacity_kwh":10,"voltage":51.2,"cycles":6000,"battery_type":"LiFePO4","operating_voltage":"44.8-57.6V","recommended_current_a":120,"recommended_power_w":6000,"max_current_a":150,"peak_current_a":150,"max_power_w":7500,"dod":"≥95%","scalability":"Up to 15 units in parallel (150 kWh)","communication":"RS485 / CAN","protection_level":"IP21","charge_temp":"0~55°C","discharge_temp":"-20~55°C","display":"LCD+LED","installation":"Wall-mounted / floor-mounted","protection":"Built-in smart BMS, breaker, fuse","warranty_years":7,"net_weight_kg":68,"gross_weight_kg":88,"dimensions":"735×433×188mm","package_dimension":"849×550×362mm","charge_voltage":"57.6V","float_voltage":"57.6V","cut_off_voltage":"48V"}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE model = 'FLA48200');

-- 校准产品编码序号
INSERT INTO sys_sequences (name, period, seq_value)
SELECT 'product', 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) FROM products
ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value));
