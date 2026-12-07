-- Felicity FLA48350TG2 储能电池（17.5kWh）资料更新
-- 该型号已存在（PRD0109），本次按最新规格书更新名称、摘要与结构化参数
-- 供应商：Felicity Solar（SUP0102）

UPDATE products SET
  name = 'Felicity FLA48350TG2 LiFePO4 Battery 17.5kWh',
  name_en = 'Felicity FLA48350TG2 LiFePO4 Battery 17.5kWh',
  spec = '17.5 kWh LiFePO4 / 51.2 V / 175 A / 8000 cycles / IP21',
  spec_json = '{"capacity_kwh":17.5,"voltage":51.2,"cycles":8000,"cycle_test_condition":"≥8000 cycles (25°C±2°C, 0.5C/0.5C, 90% DOD, 70% EOL)","battery_type":"LiFePO4","operating_voltage":"44.8-57.6V","max_current_a":175,"peak_current_a":300,"max_power_w":8750,"dod":"≥95%","scalability":"Up to 15 units in parallel (262.5 kWh)","communication":"RS485 / CAN","protection_level":"IP21","charge_temp":"0~55°C","discharge_temp":"-20~55°C","display":"LCD+LED","installation":"Floor-mounted","protection":"Built-in smart BMS, breaker, fuse","warranty_years":7,"net_weight_kg":122.5,"gross_weight_kg":144.5,"dimensions":"435×880×247mm","package_dimension":"960×555×450mm","charge_voltage":"57.6V","float_voltage":"57.6V","cut_off_voltage":"48V"}',
  supplier_id = (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  status = 'active'
WHERE model = 'FLA48350TG2';
