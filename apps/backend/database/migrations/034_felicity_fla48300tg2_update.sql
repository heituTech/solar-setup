-- Felicity FLA48300TG2 储能电池（15kWh）资料更新
-- 该型号已存在（PRD0110，此前名称被 026 迁移误写为 17.5kWh）
-- 本次按最新规格书修正名称、摘要与结构化参数
-- 供应商：Felicity Solar（SUP0102）

UPDATE products SET
  name = 'Felicity FLA48300TG2 LiFePO4 Battery 15kWh',
  name_en = 'Felicity FLA48300TG2 LiFePO4 Battery 15kWh',
  spec = '15 kWh LiFePO4 / 51.2 V / 160 A / 6000 cycles / IP21',
  spec_json = '{"capacity_kwh":15,"voltage":51.2,"cycles":6000,"cycle_test_condition":"≥6000 cycles (25°C±2°C, 0.5C/0.5C, 90% DOD, 70% EOL)","battery_type":"LiFePO4","operating_voltage":"44.8-57.6V","recommended_current_a":80,"max_current_a":160,"peak_current_a":230,"max_power_w":8000,"peak_power_w":11500,"dod":"≥95%","scalability":"Up to 15 units in parallel (225 kWh)","communication":"RS485 / CAN","protection_level":"IP21","charge_temp":"0~55°C","discharge_temp":"-20~55°C","display":"LCD+LED","installation":"Floor-mounted","protection":"Built-in smart BMS, breaker, fuse","warranty_years":7,"net_weight_kg":118.5,"gross_weight_kg":140.5,"dimensions":"435×880×247mm","package_dimension":"960×555×450mm","charge_voltage":"57.6V","float_voltage":"57.6V","cut_off_voltage":"48V"}',
  supplier_id = (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  status = 'active'
WHERE model = 'FLA48300TG2';
