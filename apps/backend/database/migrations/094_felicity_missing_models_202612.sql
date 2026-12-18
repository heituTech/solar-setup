-- Felicity 2026.12 价格表中库内缺失型号补录
-- 来源：用户提供的 Felicity 价格表图片 + Felicity 官方产品页/用户手册/规格书（说明书链接写入 spec_json.manual_url）
-- 查重规则：仅按品牌 Felicity + 型号，已存在则跳过，不重复录入
-- 价格规则：图片价格为成本价；售价 = CEILING(cost_price / 0.7)，30% 毛利率向上取整
-- 状态：图片在售清单内型号 → active；供应商统一绑定 SUP0102 Felicity Solar
-- 未补录：FLH48100UG2 1M6S Flexible Accessory（未检索到对应说明书/规格书，仅在清单中输出）
-- 官方参数与图片存在差异时以官方说明书为准，并在 spec_json.price_list_note 中标注

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity IVGM20KLP3G1 20kW Hybrid IP65',
  'Felicity IVGM20KLP3G1 20kW Hybrid IP65', NULL,
  'inverter', 'material', 'Felicity', 'IVGM20KLP3G1',
  '20kW hybrid inverter / 3-phase / 40-60V battery / 800V PV / 32kW max PV / IP65',
  '{"rated_kw":20,"rated_power_w":20000,"inverter_type":"hybrid","ip_rating":"IP65","protection_level":"IP65","phases":"Three phase","mppt_trackers":2,"pv_strings":4,"pv_max_input_power_w":32000,"pv_max_input_voltage":"800V","mppt_voltage_range":"160-650V","battery_voltage":"40-60V","max_charging_current_a":350,"max_discharging_current_a":350,"peak_off_grid_power":"2x rated power for 10s","max_efficiency":98,"parallel":"Up to 10 units","transfer_time":"<10ms","grid_voltage":"230/400Vac three-phase","communication":"RS485 / CAN; WiFi / 4G","operating_temp":"-40~60°C","net_weight_kg":48.7,"gross_weight_kg":60.2,"dimensions":"750x450x268mm","package_dimension":"889x566x397mm","warranty_years":10,"manual_url":"https://doc.felicitysolar.com/manual/Inverter/IVGM10~20KLP3G1/IVGM14KLP3G1%20IVGM15KLP3G1%20IVGM16KLP3G1%20IVGM18KLP3G1%20IVGM20KLP3G1%20User%20Guide%20-%20EN.pdf","datasheet_url":"https://doc.felicitysolar.com/Datasheet/Inverter-en/IVGM10KLP3G1%20IVGM12KLP3G1%20IVGM14KLP3G1%20IVGM15KLP3G1%20IVGM16KLP3G1%20IVGM18KLP3G1%20IVGM20KLP3G1%20%20Datasheet%20-%20EN.pdf"}',
  'pcs', 2415, 1690,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE brand = 'Felicity' AND model = 'IVGM20KLP3G1');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity T-REX-50KHP3G01 50kW Hybrid IP65',
  'Felicity T-REX-50KHP3G01 50kW Hybrid IP65', NULL,
  'inverter', 'material', 'Felicity', 'T-REX-50KHP3G01',
  '50kW hybrid inverter / 3-phase / 160-800V high-voltage battery / 1000V PV / IP65',
  '{"rated_kw":50,"rated_power_w":50000,"max_ac_output_w":55000,"inverter_type":"hybrid","ip_rating":"IP65","protection_level":"IP65","phases":"Three phase","rated_ac_voltage":"220/380Vac, 230/400Vac (-20%~+15%)","rated_output_current_a":72.5,"max_output_current_a":79.7,"battery_type":"LFP (LiFePO4)","battery_voltage":"160~800Vdc","battery_inputs":2,"max_charging_current":"50A+50A","max_discharging_current":"50A+50A","mppt_trackers":4,"strings_per_mppt":2,"pv_strings":8,"pv_max_input_power_w":65000,"pv_max_input_voltage":"1000Vdc","pv_min_input_voltage":"150Vdc","pv_startup_voltage":"250Vdc","pv_rated_input_voltage":"600Vdc","parallel":"Up to 12 units","transfer_time":"<10ms","certification":"IEC; EN; NRS; VDE4105; AS; GB/T","warranty_years":5,"manual_url":"https://www.felicitysolar.com/europe/wp-content/uploads/2025/07/T-REX-25_29.9_30_40_50KHP3G01-Hybrid-Inverter-User-Guide_compressed.pdf","datasheet_url":"https://www.felicitysolar.com/europe/wp-content/uploads/2025/07/T-REX-50KHP3G01-Inverter-Datasheet-1.pdf"}',
  'pcs', 4715, 3300,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE brand = 'Felicity' AND model = 'T-REX-50KHP3G01');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity AI100-8048 8kW Off-grid IP20',
  'Felicity AI100-8048 8kW Off-grid IP20', NULL,
  'inverter', 'material', 'Felicity', 'AI100-8048',
  '8kW off-grid all-in-one ESS inverter / 48V / 230Vac / 500V PV / IP20',
  '{"rated_kw":8,"rated_power_va":8000,"rated_power_w":8000,"inverter_type":"off_grid","ip_rating":"IP20","protection_level":"IP20","nominal_dc_input_voltage":"48VDC","nominal_input_voltage":"230Vac","input_voltage_range":"90-280Vac","nominal_input_frequency":"50Hz/60Hz (auto detection)","input_voltage_waveform":"Sinusoidal (utility or generator)","output_voltage":"230Vac","output_freq":"50Hz/60Hz","output_short_circuit_protection":"Line mode: circuit breaker; battery mode: electronic circuits","line_mode_efficiency":">95%","transfer_time":"10ms typical (UPS); 20ms typical (appliances); 50ms typical (parallel)","pass_through_without_battery":true,"max_bypass_overload_current":"53A","max_inverter_rectifier_current":"40A/8000W","max_charge_current":"150A (10-150A adjustable, 1A step)","mppt_trackers":2,"pv_strings":2,"pv_max_input_voltage":"500V","parallel":"Up to 6 units (battery must be connected)","operating_temp":"-10~50°C","warranty_years":2,"aliases":["AI 100-8048"],"price_list_note":"Price list lists IP21; official product page and user guide state IP20.","manual_url":"https://doc.felicitysolar.com/manual/All-in-One/AI100-8048/Al100-8048%20AI100-B5%20ESS%20User%20Guide%20-%20EN.pdf"}',
  'pcs', 786, 550,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE brand = 'Felicity' AND model = 'AI100-8048');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity AI100-B5 51.2V 5.12kWh IP21',
  'Felicity AI100-B5 51.2V 5.12kWh IP21', NULL,
  'battery', 'material', 'Felicity', 'AI100-B5',
  '5.12 kWh LiFePO4 / 51.2 V / 100 A / 6000 cycles / IP21',
  '{"battery_type":"LiFePO4","capacity_kwh":5.12,"voltage":51.2,"operating_voltage":"44.8-57.6V","capacity_ah":100,"recommended_current_a":100,"recommended_power_w":5000,"max_current_a":150,"max_power_w":7500,"max_peak_duration":"15s","dod":"≥95%","cycles":6000,"communication":"RS485 / CAN","protection":"Smart BMS, breaker, fuse","ip_rating":"IP21","protection_level":"IP21","scalability":"Up to 4 modules in parallel (20.48 kWh)","compatible_system":"AI100-8048 ESS","warranty_years":5,"aliases":["FLS,AI100-B5"],"manual_url":"https://doc.felicitysolar.com/manual/All-in-One/AI100-8048/Al100-8048%20AI100-B5%20ESS%20User%20Guide%20-%20EN.pdf"}',
  'pcs', 829, 580,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE brand = 'Felicity' AND model = 'AI100-B5');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity FLH48100UCG2 High-Voltage Battery Control Unit (BCU) IP20',
  'Felicity FLH48100UCG2 High-Voltage Battery Control Unit (BCU) IP20', NULL,
  'other', 'material', 'Felicity', 'FLH48100UCG2',
  'High-voltage battery control unit (BCU) for FLH48100UG2 / IP20',
  '{"component_type":"High-Voltage Battery Control Unit (BCU)","compatible_system":"FLH48100UG2","battery_type":"LiFePO4","ip_rating":"IP20","protection_level":"IP20","communication":"RS485 / CAN","dimensions":"482.6x565x150mm","net_weight_kg":10.3,"package_dimension":"687x562x269mm","package_weight_kg":16.7,"scalability":"1 controller supports 5-16 battery modules (25.6-81.92 kWh)","warranty_years":7,"manual_url":"https://doc.felicitysolar.com/User_Guide/FLH48100UG2MN_User_Guide_-_English.pdf","datasheet_url":"https://doc.felicitysolar.com/Datasheet/Battery-en/FLH48100UG2%20Datasheet%20-%20EN.pdf"}',
  'pcs', 843, 590,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE brand = 'Felicity' AND model = 'FLH48100UCG2');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity FLH48100UMG2 51.2V 5.12kWh IP20',
  'Felicity FLH48100UMG2 51.2V 5.12kWh IP20', NULL,
  'battery', 'material', 'Felicity', 'FLH48100UMG2',
  '5.12 kWh LiFePO4 battery module / 51.2 V / 100 A / 6000 cycles / IP20',
  '{"battery_type":"LiFePO4","capacity_kwh":5.12,"voltage":51.2,"capacity_ah":100,"recommended_current_a":50,"max_current_a":100,"cycles":6000,"dod":"90%","ip_rating":"IP20","protection_level":"IP20","communication":"RS485 / CAN","protection":"Aerosol fire suppression, smart BMS, breaker, fuse","compatible_system":"FLH48100UG2","dimensions":"482.6×565×133mm","net_weight_kg":41.3,"package_dimension":"687×562×250mm","package_weight_kg":45,"warranty_years":7,"manual_url":"https://doc.felicitysolar.com/User_Guide/FLH48100UG2MN_User_Guide_-_English.pdf","datasheet_url":"https://doc.felicitysolar.com/Datasheet/Battery-en/FLH48100UG2%20Datasheet%20-%20EN.pdf"}',
  'pcs', 858, 600,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE brand = 'Felicity' AND model = 'FLH48100UMG2');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity FLH48100R13G2 High-Voltage Battery Rack 13-Tier IP20',
  'Felicity FLH48100R13G2 High-Voltage Battery Rack 13-Tier IP20', NULL,
  'other', 'material', 'Felicity', 'FLH48100R13G2',
  '13-tier high-voltage battery rack for FLH48100UG2 / IP20',
  '{"component_type":"High-Voltage Battery Rack (13-tier)","compatible_system":"FLH48100UG2","rack_tiers":13,"max_battery_modules":12,"ip_rating":"IP20","protection_level":"IP20","dimensions":"590×532×2087.5mm","net_weight_kg":49,"package_dimension":"657×138×2167mm","package_weight_kg":57,"installation":"Floor-standing rack, integrated grounding","warranty_years":7,"aliases":["FLS,FLH48100R13G2"],"manual_url":"https://doc.felicitysolar.com/User_Guide/FLH48100UG2MN_User_Guide_-_English.pdf","datasheet_url":"https://doc.felicitysolar.com/Datasheet/Battery-en/FLH48100UG2%20Datasheet%20-%20EN.pdf"}',
  'pcs', 429, 300,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE brand = 'Felicity' AND model = 'FLH48100R13G2');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity HOPE1000 Portable Power Station 1kWh 250W IP20',
  'Felicity HOPE1000 Portable Power Station 1kWh 250W IP20', NULL,
  'other', 'material', 'Felicity', 'HOPE1000',
  '1 kWh LiFePO4 portable power station / 250 W AC output / 200 W PV input / IP20',
  '{"battery_type":"LiFePO4","capacity_kwh":1,"battery_capacity":"1kWh (LiFePO4, 314Ah)","rated_power_w":250,"ac_output_voltage":"230Vac ±10% (50Hz)","pv_max_input_power":"200W (12-36V)","ac_charging_power":"250W (150~264Vac)","ac_input_frequency":"45~55Hz","ip_rating":"IP20","protection_level":"IP20","net_weight_kg":8.7,"dimensions":"210×130×288mm","protection":"Overcharge / over-discharge / overcurrent / overload / short circuit","certification":"UN38.3","warranty_years":2,"aliases":["Hope 1000w"],"price_list_note":"Price list lists Hope 1000w and 0.87kg; official HOPE1000 is rated 250W and weighs 8.7kg.","manual_url":"https://doc.felicitysolar.com/manual/Lithium-battery/HOPE1000/HOPE1000%20User%20Guide%20-%20EN.pdf","datasheet_url":"https://doc.felicitysolar.com/Datasheet/Battery-en/HOPE1000%20Datasheet%20-%20EN.pdf"}',
  'pcs', 236, 165,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE brand = 'Felicity' AND model = 'HOPE1000');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity SCCM6048-III MPPT Solar Charge Controller 60A 48V IP21',
  'Felicity SCCM6048-III MPPT Solar Charge Controller 60A 48V IP21', NULL,
  'other', 'material', 'Felicity', 'SCCM6048-III',
  '60 A MPPT solar charge controller / 12V 24V 48V auto / 145V max PV / IP21',
  '{"max_charge_current_a":60,"nominal_system_voltage":"12V/24V/48V (auto detection)","max_solar_input_voltage":"145V","pv_startup_voltage":"20V","transient_surge_protection":"4500W/port","charging_algorithm":"3-step","charging_stages":"Bulk, Absorption, Float","max_efficiency":98,"battery_type":"Lithium / AGM / GEL / lead-acid","communication":"MODBUS / CAN","ip_rating":"IP21","protection_level":"IP21","warranty_years":2,"manual_url":"https://doc.felicitysolar.com/manual/MPPT-Controller/SCCM3024-III%20SCCM4524-III%20SCCM4548-III%20SCCM6048-III%20SCCM8048-III%20SCCM10048-III%20SCCM12048-III%20User%20Guide%20-%20EN.pdf","datasheet_url":"https://doc.felicitysolar.com/Datasheet/Inverter-en/SCCM3024-III%20SCCM4524-III%20SCCM4548-III%20SCCM6048-III%20SCCM8048-III%20SCCM10048-III%20SCCM12048-III%20Datasheet%20-%20EN.pdf"}',
  'pcs', 122, 85,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE brand = 'Felicity' AND model = 'SCCM6048-III');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity BTCB0606 Battery Combiner Box 6-in 6-out 125A IP65',
  'Felicity BTCB0606 Battery Combiner Box 6-in 6-out 125A IP65', NULL,
  'distribution_box', 'material', 'Felicity', 'BTCB0606',
  'Battery combiner box / 6 in 6 out / 80V 125A per branch / IP65',
  '{"product_type":"Battery combiner box","inputs_outputs":"6 in 6 out","max_input_paths":6,"branch_rated_voltage":"80V","branch_rated_current_a":125,"battery_switch":"PEBS-L","installation":"Wall-mounted","accessories":"Screws, lifting lugs, wall fasteners","ip_rating":"IP65","protection_level":"IP65","aliases":["BTCB0606-120"],"warranty_years":2,"manual_url":"https://doc.felicitysolar.com/manual/PVCB/Battery-Combiner-Box/BTCB0606-BTCB0303%20User%20Guide%20-%20EN.pdf"}',
  'pcs', 172, 120,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE brand = 'Felicity' AND model = 'BTCB0606');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity PVCB0801 PV Combiner Box 8-in 1-out 500V IP54',
  'Felicity PVCB0801 PV Combiner Box 8-in 1-out 500V IP54', NULL,
  'distribution_box', 'material', 'Felicity', 'PVCB0801',
  'PV combiner box / 8 in 1 out / 500V / 15A per string / IP54',
  '{"max_input_voltage":"500V","max_input_paths":8,"output_paths":1,"max_input_current_a":15,"spd":"Surge protection device (switch)","enclosure":"Metal","ip_rating":"IP54","protection_level":"IP54","operating_temp":"-10~40°C","warranty_years":2,"price_list_note":"Price list lists IP65; official product page and user guide state IP54.","manual_url":"https://doc.felicitysolar.com/manual/PVCB/PV-Combiner-Box/PVCB0601%20PVCB0801%20%20User%20Guide%20-%20EN.pdf"}',
  'pcs', 140, 98,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE brand = 'Felicity' AND model = 'PVCB0801');

-- 校准产品编码序号
INSERT INTO sys_sequences (name, period, seq_value)
SELECT 'product', 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) FROM products
ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value));
