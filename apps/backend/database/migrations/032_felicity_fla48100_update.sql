-- Felicity FLA48100 储能电池（5.12kWh）资料更新
-- 该型号已存在（PRD0111，此前名称被 026 迁移误改为 "PV Bracket - Post"）
-- 本次按最新规格书修正名称、摘要与结构化参数
-- 供应商：Felicity Solar（SUP0102）

UPDATE products SET
  name = 'Felicity FLA48100 LiFePO4 Battery 5.12kWh',
  name_en = 'Felicity FLA48100 LiFePO4 Battery 5.12kWh',
  spec = '5.12 kWh LiFePO4 / 51.2 V / 150 A / 6000 cycles / IP21',
  spec_json = '{"capacity_kwh":5.12,"voltage":51.2,"cycles":6000,"battery_type":"LiFePO4","operating_voltage":"44.8-57.6V","recommended_current_a":100,"recommended_power_w":5000,"max_current_a":150,"peak_current_a":150,"max_power_w":7500,"dod":"≥95%","scalability":"Up to 15 units in parallel (76.8 kWh)","communication":"RS485 / CAN","protection_level":"IP21","charge_temp":"0~55°C","discharge_temp":"-20~55°C","display":"LCD+LED","installation":"Wall-mounted / floor-mounted","protection":"Built-in smart BMS, breaker, fuse","warranty_years":7,"net_weight_kg":48,"gross_weight_kg":55,"dimensions":"663×400×178mm","package_dimension":"782×522×262mm","charge_voltage":"57.6V","float_voltage":"57.6V","cut_off_voltage":"48V"}',
  supplier_id = (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  status = 'active'
WHERE model = 'FLA48100';
