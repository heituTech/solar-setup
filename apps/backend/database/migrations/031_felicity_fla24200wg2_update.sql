-- Felicity FLA24200WG2 储能电池（5kWh）资料更新
-- 该型号已存在（PRD0112），本次按最新规格书更新名称、摘要与结构化参数
-- 供应商：Felicity Solar（SUP0102）

UPDATE products SET
  name = 'Felicity FLA24200WG2 LiFePO4 Battery 5kWh',
  name_en = 'Felicity FLA24200WG2 LiFePO4 Battery 5kWh',
  spec = '5 kWh LiFePO4 / 25.6 V / 150 A / 6000 cycles / IP21',
  spec_json = '{"capacity_kwh":5,"voltage":25.6,"cycles":6000,"battery_type":"LiFePO4","operating_voltage":"22.4-28.8V","max_current_a":150,"peak_current_a":200,"max_power_w":3840,"dod":"≥95%","scalability":"Up to 15 units in parallel (75 kWh)","communication":"RS485 / CAN","protection_level":"IP21","charge_temp":"0~55°C","discharge_temp":"-20~55°C","display":"LCD+LED","installation":"Wall-mounted / floor-mounted","protection":"Built-in smart BMS, fuse","warranty_years":7,"net_weight_kg":37,"gross_weight_kg":42,"dimensions":"445×433×194mm","package_dimension":"555×547×262mm","charge_voltage":"28.8V","float_voltage":"28.8V","cut_off_voltage":"24V"}',
  supplier_id = (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  status = 'active'
WHERE model = 'FLA24200WG2';
