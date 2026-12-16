-- Felicity 产品补充：IVEM4024-II、IVGM5/6/7K6/8KLP2G1
-- 来源：用户提供的 6 张规格图；本批 IVEM/IVGM 均为 Inverter，FLH48100UG2 为 Battery，无 All in one
-- 查重规则：仅按品牌 Felicity + 型号，不看供应商；EU 后缀是基础型号的单相别名，不另建重复产品
-- 图片未提供价格，成本价与售价保持 0；已有型号不更新、不重复录入

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity IVEM4024-II Off-Grid Inverter 4kW',
  'Felicity IVEM4024-II Off-Grid Inverter 4kW', NULL,
  'inverter', 'material', 'Felicity', 'IVEM4024-II',
  '4kW off-grid inverter / 24V / 230Vac / 500V PV / 6000W PV input / 120A charging',
  '{"rated_power_va":4000,"rated_power_w":4000,"battery_voltage":"24V","waveform":"Pure sine wave","output_voltage":"230Vac +/-5%","output_freq":"50/60Hz +/-0.3Hz (adjustable)","parallel":"No","peak_efficiency":93,"line_mode_efficiency":">93%","transfer_time":"10ms UPS / 20ms appliances","pass_through_without_battery":true,"max_bypass_overload_current":"30A","max_inverter_rectifier_current":"30A/4000W","overload_protection":"Load>200% 200ms; >150% 5.5s; >120% 7.5s; >105% 10.5s","surge_rating":"2x rated power for 5s","capable_starting_electric_motor":true,"output_short_circuit_protection":true,"cold_start_voltage":"23V","low_battery_alarm":"22.5V (<50% load) / 22.0V (>=50% load)","low_battery_alarm_recovery":"23.5V (<50% load) / 23.0V (>=50% load)","low_battery_shutdown":"21.5V (<50% load) / 21.0V (>=50% load)","high_dc_alarm_fault":"31V +/-0.4V","high_dc_recovery":"30V +/-0.4V","nominal_ac_input_voltage":"230Vac","ac_input_voltage_range":"90-280Vac appliances / 180-280Vac computers","ac_input_frequency":"50/60Hz auto detection","pv_max_open_circuit_voltage":"500V","pv_voltage_working_range":"60-500V","pv_max_input_power":"6000W","max_solar_charging_current":"120A","max_charging_current_pv_grid_gen":"120A","pv_max_input_current":"27A","pv_min_startup_voltage":"60V","charge_algorithm":"Boost CC -> Boost CV -> Float","battery_type_setting":"AGM 28.2V/27V; Flooded 29.2V/27V; Self-defined/Lithium adjustable up to 30V","output_derating":"AC input below 170V or DC input below 25V triggers output derating","operating_temp":"-10~50C","storage_temp":"-15~60C","net_weight_kg":10.4,"gross_weight_kg":11.9,"dimensions":"430x310x120mm","package_dimension":"507x387x197mm"}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE brand = 'Felicity' AND model = 'IVEM4024-II');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity IVGM5KLP2G1 Hybrid Inverter 5kW',
  'Felicity IVGM5KLP2G1 Hybrid Inverter 5kW', NULL,
  'inverter', 'material', 'Felicity', 'IVGM5KLP2G1',
  '5kW hybrid inverter / 40-60V battery / 500V PV / 7500W recommended PV / IP65',
  '{"rated_power_w":5000,"battery_voltage":"40-60V","max_charging_current_a":120,"max_discharging_current_a":120,"battery_charge_discharge_power_w":5000,"battery_type":"Li-Ion / Lead-acid","charging_curve":"3 stages / equalization","charging_strategy_li_ion":"Self-adaption to BMS","pv_max_recommended_power_w":7500,"pv_max_open_circuit_voltage":"500V","pv_min_startup_voltage":"100V","pv_voltage_working_range":"90-500V","mppt_voltage_range":"120-425V","mppt_full_load_range":"290-425V","nominal_pv_voltage":"380V","pv_input_current":"13A+13A","pv_short_circuit_current":"17A+17A","mppt_trackers":"2","strings_per_mppt":"1+1","nominal_grid_voltage":"120/240Vac split phase; 208Vac 2/3 phase; 220/230Vac single phase","grid_frequency":"50/60Hz","max_ac_output_w":5500,"ac_output_rated_current_a":20.8,"max_output_current_a":22.9,"max_continuous_ac_passthrough_a":40,"power_factor":">0.99","displacement_power_factor":"0.8 leading to 0.8 lagging","thdi":"<3%","backup_rated_power_w":5000,"backup_max_output_current_a":40,"rated_ac_output_voltage":"120/240Vac split phase; 208Vac 2/3 phase; 220/230Vac single phase","rated_ac_output_frequency":"50/60Hz","max_efficiency":97.6,"euro_efficiency":97,"mppt_efficiency":99.9,"protections":["Output over-current","Output over-power","Output shorted","Anti-islanding","GFCI","AFCI","Insulation resistor detection"],"operating_temp":"-25~60C (>45C derating)","protection_level":"IP65","operating_humidity":"0-95%","cooling":"Smart cooling","noise":"<35dB","altitude":"2000m","communication":"RS232 / RS485","bms_communication":"CAN / RS485","monitor_module":"Wi-Fi / GPRS","display":"LCD+LED","installation":"Wall-mounted","warranty_years":10,"grid_regulation":"VDE-AR-N 4105; G99/1; EN50549-1; CEI 0-21; AS 4777.2; NRS 097-2-1","safety_regulation":"IEC 62109-1/2; IEC 62040-1","emc":"EN61000-6-1; EN61000-6-3","net_weight_kg":33.5,"gross_weight_kg":40.5,"dimensions":"430x654x243mm","package_dimension":"787x547x358mm","aliases":["IVGM5KLP2G1-EU"],"grid_type_note":"Split-phase model can be derived to the single-phase EU model through Grid Type setting."}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE brand = 'Felicity' AND model IN ('IVGM5KLP2G1', 'IVGM5KLP2G1-EU', 'IVGM5KLP2G1/-EU'));

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity IVGM6KLP2G1 Hybrid Inverter 6kW',
  'Felicity IVGM6KLP2G1 Hybrid Inverter 6kW', NULL,
  'inverter', 'material', 'Felicity', 'IVGM6KLP2G1',
  '6kW hybrid inverter / 40-60V battery / 500V PV / 9000W recommended PV / IP65',
  '{"rated_power_w":6000,"battery_voltage":"40-60V","max_charging_current_a":135,"max_discharging_current_a":135,"battery_charge_discharge_power_w":6000,"battery_type":"Li-Ion / Lead-acid","charging_curve":"3 stages / equalization","charging_strategy_li_ion":"Self-adaption to BMS","pv_max_recommended_power_w":9000,"pv_max_open_circuit_voltage":"500V","pv_min_startup_voltage":"100V","pv_voltage_working_range":"90-500V","mppt_voltage_range":"120-425V","mppt_full_load_range":"230-425V","nominal_pv_voltage":"380V","pv_input_current":"26A+13A","pv_short_circuit_current":"44A+17A","mppt_trackers":"2","strings_per_mppt":"1+1","nominal_grid_voltage":"120/240Vac split phase; 208Vac 2/3 phase; 220/230Vac single phase","grid_frequency":"50/60Hz","max_ac_output_w":6600,"ac_output_rated_current_a":25,"max_output_current_a":27.5,"max_continuous_ac_passthrough_a":40,"power_factor":">0.99","displacement_power_factor":"0.8 leading to 0.8 lagging","thdi":"<3%","backup_rated_power_w":6000,"backup_max_output_current_a":40,"rated_ac_output_voltage":"120/240Vac split phase; 208Vac 2/3 phase; 220/230Vac single phase","rated_ac_output_frequency":"50/60Hz","max_efficiency":97.6,"euro_efficiency":97,"mppt_efficiency":99.9,"protections":["Output over-current","Output over-power","Output shorted","Anti-islanding","GFCI","AFCI","Insulation resistor detection"],"operating_temp":"-25~60C (>45C derating)","protection_level":"IP65","operating_humidity":"0-95%","cooling":"Smart cooling","noise":"<35dB","altitude":"2000m","communication":"RS232 / RS485","bms_communication":"CAN / RS485","monitor_module":"Wi-Fi / GPRS","display":"LCD+LED","installation":"Wall-mounted","warranty_years":10,"grid_regulation":"VDE-AR-N 4105; G99/1; EN50549-1; CEI 0-21; AS 4777.2; NRS 097-2-1","safety_regulation":"IEC 62109-1/2; IEC 62040-1","emc":"EN61000-6-1; EN61000-6-3","net_weight_kg":33.5,"gross_weight_kg":40.5,"dimensions":"430x654x243mm","package_dimension":"787x547x358mm","aliases":["IVGM6KLP2G1-EU"],"grid_type_note":"Split-phase model can be derived to the single-phase EU model through Grid Type setting."}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE brand = 'Felicity' AND model IN ('IVGM6KLP2G1', 'IVGM6KLP2G1-EU', 'IVGM6KLP2G1/-EU'));

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity IVGM7K6LP2G1 Hybrid Inverter 7.6kW',
  'Felicity IVGM7K6LP2G1 Hybrid Inverter 7.6kW', NULL,
  'inverter', 'material', 'Felicity', 'IVGM7K6LP2G1',
  '7.6kW hybrid inverter / 40-60V battery / 500V PV / 11400W recommended PV / IP65',
  '{"rated_power_w":7600,"battery_voltage":"40-60V","max_charging_current_a":190,"max_discharging_current_a":190,"battery_charge_discharge_power_w":7600,"battery_type":"Li-Ion / Lead-acid","charging_curve":"3 stages / equalization","charging_strategy_li_ion":"Self-adaption to BMS","pv_max_recommended_power_w":11400,"pv_max_open_circuit_voltage":"500V","pv_min_startup_voltage":"100V","pv_voltage_working_range":"90-500V","mppt_voltage_range":"120-425V","mppt_full_load_range":"230-425V","nominal_pv_voltage":"380V","pv_input_current":"26A+26A","pv_short_circuit_current":"44A+44A","mppt_trackers":"2","strings_per_mppt":"2","nominal_grid_voltage":"120/240Vac split phase; 208Vac 2/3 phase; 220/230Vac single phase","grid_frequency":"50/60Hz","max_ac_output_w":8360,"ac_output_rated_current_a":31.7,"max_output_current_a":34.8,"max_continuous_ac_passthrough_a":50,"power_factor":">0.99","displacement_power_factor":"0.8 leading to 0.8 lagging","thdi":"<3%","backup_rated_power_w":7600,"backup_max_output_current_a":40,"rated_ac_output_voltage":"120/240Vac split phase; 208Vac 2/3 phase; 220/230Vac single phase","rated_ac_output_frequency":"50/60Hz","max_efficiency":97.6,"euro_efficiency":97,"mppt_efficiency":99.9,"protections":["Output over-current","Output over-power","Output shorted","Anti-islanding","GFCI","AFCI","Insulation resistor detection"],"operating_temp":"-25~60C (>45C derating)","protection_level":"IP65","operating_humidity":"0-95%","cooling":"Smart cooling","noise":"<35dB","altitude":"2000m","communication":"RS232 / RS485","bms_communication":"CAN / RS485","monitor_module":"Wi-Fi / GPRS","display":"LCD+LED","installation":"Wall-mounted","warranty_years":10,"grid_regulation":"VDE-AR-N 4105; G99/1; EN50549-1; CEI 0-21; AS 4777.2; NRS 097-2-1","safety_regulation":"IEC 62109-1/2; IEC 62040-1","emc":"EN61000-6-1; EN61000-6-3","net_weight_kg":33.5,"gross_weight_kg":40.5,"dimensions":"430x654x243mm","package_dimension":"787x547x358mm","aliases":["IVGM7K6LP2G1-EU"],"grid_type_note":"Split-phase model can be derived to the single-phase EU model through Grid Type setting."}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE brand = 'Felicity' AND model IN ('IVGM7K6LP2G1', 'IVGM7K6LP2G1-EU', 'IVGM7K6LP2G1/-EU'));

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity IVGM8KLP2G1 Hybrid Inverter 8kW',
  'Felicity IVGM8KLP2G1 Hybrid Inverter 8kW', NULL,
  'inverter', 'material', 'Felicity', 'IVGM8KLP2G1',
  '8kW hybrid inverter / 40-60V battery / 500V PV / 12000W recommended PV / IP65',
  '{"rated_power_w":8000,"battery_voltage":"40-60V","max_charging_current_a":190,"max_discharging_current_a":190,"battery_charge_discharge_power_w":8000,"battery_type":"Li-Ion / Lead-acid","charging_curve":"3 stages / equalization","charging_strategy_li_ion":"Self-adaption to BMS","pv_max_recommended_power_w":12000,"pv_max_open_circuit_voltage":"500V","pv_min_startup_voltage":"100V","pv_voltage_working_range":"90-500V","mppt_voltage_range":"120-425V","mppt_full_load_range":"230-425V","nominal_pv_voltage":"380V","pv_input_current":"26A+26A","pv_short_circuit_current":"44A+44A","mppt_trackers":"2","strings_per_mppt":"2","nominal_grid_voltage":"120/240Vac split phase; 208Vac 2/3 phase; 220/230Vac single phase","grid_frequency":"50/60Hz","max_ac_output_w":8800,"ac_output_rated_current_a":33.3,"max_output_current_a":36.7,"max_continuous_ac_passthrough_a":50,"power_factor":">0.99","displacement_power_factor":"0.8 leading to 0.8 lagging","thdi":"<3%","backup_rated_power_w":8000,"backup_max_output_current_a":40,"rated_ac_output_voltage":"120/240Vac split phase; 208Vac 2/3 phase; 220/230Vac single phase","rated_ac_output_frequency":"50/60Hz","max_efficiency":97.6,"euro_efficiency":97,"mppt_efficiency":99.9,"protections":["Output over-current","Output over-power","Output shorted","Anti-islanding","GFCI","AFCI","Insulation resistor detection"],"operating_temp":"-25~60C (>45C derating)","protection_level":"IP65","operating_humidity":"0-95%","cooling":"Smart cooling","noise":"<35dB","altitude":"2000m","communication":"RS232 / RS485","bms_communication":"CAN / RS485","monitor_module":"Wi-Fi / GPRS","display":"LCD+LED","installation":"Wall-mounted","warranty_years":10,"grid_regulation":"VDE-AR-N 4105; G99/1; EN50549-1; CEI 0-21; AS 4777.2; NRS 097-2-1","safety_regulation":"IEC 62109-1/2; IEC 62040-1","emc":"EN61000-6-1; EN61000-6-3","net_weight_kg":33.5,"gross_weight_kg":40.5,"dimensions":"430x654x243mm","package_dimension":"787x547x358mm","aliases":["IVGM8KLP2G1-EU"],"grid_type_note":"Split-phase model can be derived to the single-phase EU model through Grid Type setting."}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE brand = 'Felicity' AND model IN ('IVGM8KLP2G1', 'IVGM8KLP2G1-EU', 'IVGM8KLP2G1/-EU'));

-- 校准产品编码序号
INSERT INTO sys_sequences (name, period, seq_value)
SELECT 'product', 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) FROM products
ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value));
