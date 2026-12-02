-- Felicity 户用储能电池：FLA48350TG2（17.5kWh LiFePO4）
-- 供应商：广州菲利斯 Felicity Solar（SUP0102）
-- 编码按当前最大产品编号自动顺延，避免与界面新增的产品冲突
INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity FLA48350TG2 储能电池 17.5kWh',
  'Felicity FLA48350TG2 LiFePO4 Battery 17.5kWh',
  'ថ្មផ្ទុកថាមពល Felicity FLA48350TG2 17.5kWh',
  'battery', 'material', 'Felicity', 'FLA48350TG2',
  '17.5kWh 磷酸铁锂 / 51.2V / 175A / 8000次循环 / IP21',
  '{"capacity_kwh":17.5,"voltage":51.2,"cycles":8000,"battery_type":"磷酸铁锂 LiFePO4","operating_voltage":"44.8-57.6V","max_current_a":175,"peak_current_a":300,"max_power_w":8750,"dod":"≥95%","scalability":"最多 15 台并联（262.5kWh）","communication":"RS485 / CAN","protection_level":"IP21","charge_temp":"0~55°C","discharge_temp":"-20~55°C","display":"LCD+LED","installation":"落地安装","protection":"内置智能 BMS、断路器、熔断器","warranty_years":7,"net_weight_kg":115,"gross_weight_kg":133.5,"dimensions":"435×880×247mm","package_dimension":"948×533×441mm","charge_voltage":"57.6V","float_voltage":"57.6V","cut_off_voltage":"48V"}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE model = 'FLA48350TG2');

-- 校准产品编码序号
INSERT INTO sys_sequences (name, period, seq_value)
SELECT 'product', 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) FROM products
ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value));
