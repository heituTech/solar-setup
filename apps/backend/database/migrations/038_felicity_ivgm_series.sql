-- Felicity IVGM 系列三相高压混合逆变器（附录 I）
-- 型号：IVGM50KHP3G2 / IVGM40KHP3G2 / IVGM30KHP3G2 / IVGM29KHP3G2 / IVGM25KHP3G2
-- 供应商：Felicity Solar（SUP0102）
-- 型号查重：按 model 去重，已存在则跳过，可重复执行
-- 编码按当前最大产品编号自动顺延

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity IVGM50KHP3G2 Three-Phase Hybrid Inverter 50kW',
  'Felicity IVGM50KHP3G2 Three-Phase Hybrid Inverter 50kW',
  NULL,
  'inverter', 'material', 'Felicity', 'IVGM50KHP3G2',
  '50 kW three-phase hybrid inverter / 160-800 Vdc battery / 4 MPPT / 100 kW PV access / IP65',
  '{"rated_kw":50,"phases":"Three phase (3L+N+PE)","topology":"3L+N+PE","phases_count":3,"rated_input_voltage":"220/380VAC, 230/400VAC (-20%~+15%)","input_freq_range":"45-55Hz / 55-65Hz","rated_power_battery_w":50000,"rated_power_pv_w":80000,"output_voltage":"220/380VAC, 230/400VAC (-20%~+15%)","output_freq":"50Hz/60Hz","waveform":"Pure sine wave","thdi":"<3% (at rated power)","power_factor":"0.8 leading to 0.8 lagging","dc_injection_current":"<0.5% In","transfer_time":"10 ms (UPS) / 20 ms (APL)","peak_power_va":75000,"peak_power_note":"1.5 times rated power, 10 s","rated_output_current":"72.5A","max_output_current":"79.7A","max_output_overcurrent_protection":"192A","max_ac_input_output_power":"55kW","max_ac_passthrough_current":"200A","max_efficiency":97.6,"euro_efficiency":97,"mppt_efficiency":99.9,"battery_type":"LFP (LiFePO4)","battery_voltage":"160-800Vdc","battery_inputs":2,"max_charge_current":"50A+50A","max_discharge_current":"50A+50A","pv_charge_mode":"MPPT","max_pv_access_power":"100kW","pv_max_input_power":"80kW","mppt":4,"mppt_strings":"2 strings per MPPT","mppt_voltage_range":"150-850Vdc","mppt_best_voltage_range":"555-850Vdc","pv_start_up_voltage":"180Vdc","pv_min_input_voltage":"150Vdc","pv_max_input_voltage":"1000Vdc","rated_pv_input_voltage":"600Vdc","pv_max_input_current":"36A+36A+36A","pv_max_short_circuit_current":"55A+55A+55A","protections":"Integrated (PV/battery reverse polarity, lightning, insulation monitoring, residual current, output overcurrent/short circuit/overvoltage, anti-islanding, AC lightning)","surge_protection":"Type II (DC), Type II (AC)","overvoltage_category":"OVC II (DC), OVC III (AC)","grid_regulation":"NRS 097-2-1, VDE4105, EN50549-1, AS 4777.2, GB/T 34120, GB/T 34133, GB/T 34129","communication":"RS485, CAN","monitor":"WiFi/GPRS","ip_rating":"IP65","cooling":"Smart cooling","operating_temp":"-40~+60°C (>50°C derating)","operating_humidity":"0-95% (non-condensing)","altitude":"3000 m (>2000 m derating)","installation":"Wall-mounted","net_weight_kg":87.1,"gross_weight_kg":107.1,"dimensions":"940×582×340 mm","package_dimension":"1114×774×469 mm","warranty_years":10,"certification":"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2"}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE model = 'IVGM50KHP3G2');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity IVGM40KHP3G2 Three-Phase Hybrid Inverter 40kW',
  'Felicity IVGM40KHP3G2 Three-Phase Hybrid Inverter 40kW',
  NULL,
  'inverter', 'material', 'Felicity', 'IVGM40KHP3G2',
  '40 kW three-phase hybrid inverter / 160-800 Vdc battery / 3 MPPT / 80 kW PV access / IP65',
  '{"rated_kw":40,"phases":"Three phase (3L+N+PE)","topology":"3L+N+PE","phases_count":3,"rated_input_voltage":"220/380VAC, 230/400VAC (-20%~+15%)","input_freq_range":"45-55Hz / 55-65Hz","rated_power_battery_w":40000,"rated_power_pv_w":64000,"output_voltage":"220/380VAC, 230/400VAC (-20%~+15%)","output_freq":"50Hz/60Hz","waveform":"Pure sine wave","thdi":"<3% (at rated power)","power_factor":"0.8 leading to 0.8 lagging","dc_injection_current":"<0.5% In","transfer_time":"10 ms (UPS) / 20 ms (APL)","peak_power_va":60000,"peak_power_note":"1.5 times rated power, 10 s","rated_output_current":"58A","max_output_current":"63.8A","max_output_overcurrent_protection":"144A","max_ac_input_output_power":"44kW","max_ac_passthrough_current":"200A","max_efficiency":97.6,"euro_efficiency":97,"mppt_efficiency":99.9,"battery_type":"LFP (LiFePO4)","battery_voltage":"160-800Vdc","battery_inputs":2,"max_charge_current":"50A+50A","max_discharge_current":"50A+50A","pv_charge_mode":"MPPT","max_pv_access_power":"80kW","pv_max_input_power":"64kW","mppt":3,"mppt_strings":"2 strings per MPPT","mppt_voltage_range":"150-850Vdc","mppt_best_voltage_range":"444-850Vdc","pv_start_up_voltage":"180Vdc","pv_min_input_voltage":"150Vdc","pv_max_input_voltage":"1000Vdc","rated_pv_input_voltage":"600Vdc","pv_max_input_current":"36A+36A+36A","pv_max_short_circuit_current":"55A+55A+55A","protections":"Integrated (PV/battery reverse polarity, lightning, insulation monitoring, residual current, output overcurrent/short circuit/overvoltage, anti-islanding, AC lightning)","surge_protection":"Type II (DC), Type II (AC)","overvoltage_category":"OVC II (DC), OVC III (AC)","grid_regulation":"NRS 097-2-1, VDE4105, EN50549-1, AS 4777.2, GB/T 34120, GB/T 34133, GB/T 34129","communication":"RS485, CAN","monitor":"WiFi/GPRS","ip_rating":"IP65","cooling":"Smart cooling","operating_temp":"-40~+60°C (>50°C derating)","operating_humidity":"0-95% (non-condensing)","altitude":"3000 m (>2000 m derating)","installation":"Wall-mounted","net_weight_kg":87.1,"gross_weight_kg":107.1,"dimensions":"940×582×340 mm","package_dimension":"1114×774×469 mm","warranty_years":10,"certification":"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2"}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE model = 'IVGM40KHP3G2');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity IVGM30KHP3G2 Three-Phase Hybrid Inverter 30kW',
  'Felicity IVGM30KHP3G2 Three-Phase Hybrid Inverter 30kW',
  NULL,
  'inverter', 'material', 'Felicity', 'IVGM30KHP3G2',
  '30 kW three-phase hybrid inverter / 160-800 Vdc battery / 3 MPPT / 60 kW PV access / IP65',
  '{"rated_kw":30,"phases":"Three phase (3L+N+PE)","topology":"3L+N+PE","phases_count":3,"rated_input_voltage":"220/380VAC, 230/400VAC (-20%~+15%)","input_freq_range":"45-55Hz / 55-65Hz","rated_power_battery_w":30000,"rated_power_pv_w":48000,"output_voltage":"220/380VAC, 230/400VAC (-20%~+15%)","output_freq":"50Hz/60Hz","waveform":"Pure sine wave","thdi":"<3% (at rated power)","power_factor":"0.8 leading to 0.8 lagging","dc_injection_current":"<0.5% In","transfer_time":"10 ms (UPS) / 20 ms (APL)","peak_power_va":45000,"peak_power_note":"1.5 times rated power, 10 s","rated_output_current":"43.5A","max_output_current":"47.9A","max_output_overcurrent_protection":"144A","max_ac_input_output_power":"33kW","max_ac_passthrough_current":"200A","max_efficiency":97.6,"euro_efficiency":97,"mppt_efficiency":99.9,"battery_type":"LFP (LiFePO4)","battery_voltage":"160-800Vdc","battery_inputs":2,"max_charge_current":"50A+50A","max_discharge_current":"50A+50A","pv_charge_mode":"MPPT","max_pv_access_power":"60kW","pv_max_input_power":"48kW","mppt":3,"mppt_strings":"2 strings per MPPT","mppt_voltage_range":"150-850Vdc","mppt_best_voltage_range":"444-850Vdc","pv_start_up_voltage":"180Vdc","pv_min_input_voltage":"150Vdc","pv_max_input_voltage":"1000Vdc","rated_pv_input_voltage":"600Vdc","pv_max_input_current":"36A+36A","pv_max_short_circuit_current":"55A+55A","protections":"Integrated (PV/battery reverse polarity, lightning, insulation monitoring, residual current, output overcurrent/short circuit/overvoltage, anti-islanding, AC lightning)","surge_protection":"Type II (DC), Type II (AC)","overvoltage_category":"OVC II (DC), OVC III (AC)","grid_regulation":"NRS 097-2-1, VDE4105, EN50549-1, AS 4777.2, GB/T 34120, GB/T 34133, GB/T 34129","communication":"RS485, CAN","monitor":"WiFi/GPRS","ip_rating":"IP65","cooling":"Smart cooling","operating_temp":"-40~+60°C (>50°C derating)","operating_humidity":"0-95% (non-condensing)","altitude":"3000 m (>2000 m derating)","installation":"Wall-mounted","net_weight_kg":87.1,"gross_weight_kg":107.1,"dimensions":"940×582×340 mm","package_dimension":"1114×774×469 mm","warranty_years":10,"certification":"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2"}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE model = 'IVGM30KHP3G2');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity IVGM29KHP3G2 Three-Phase Hybrid Inverter 29.9kW',
  'Felicity IVGM29KHP3G2 Three-Phase Hybrid Inverter 29.9kW',
  NULL,
  'inverter', 'material', 'Felicity', 'IVGM29KHP3G2',
  '29.9 kW three-phase hybrid inverter / 160-800 Vdc battery / 2 MPPT / 59.8 kW PV access / IP65',
  '{"rated_kw":29.9,"phases":"Three phase (3L+N+PE)","topology":"3L+N+PE","phases_count":3,"rated_input_voltage":"220/380VAC, 230/400VAC (-20%~+15%)","input_freq_range":"45-55Hz / 55-65Hz","rated_power_battery_w":29900,"rated_power_pv_w":47840,"output_voltage":"220/380VAC, 230/400VAC (-20%~+15%)","output_freq":"50Hz/60Hz","waveform":"Pure sine wave","thdi":"<3% (at rated power)","power_factor":"0.8 leading to 0.8 lagging","dc_injection_current":"<0.5% In","transfer_time":"10 ms (UPS) / 20 ms (APL)","peak_power_va":44850,"peak_power_note":"1.5 times rated power, 10 s","rated_output_current":"43.4A","max_output_current":"43.4A","max_ac_input_output_power":"29.9kW","max_ac_passthrough_current":"200A","max_efficiency":97.6,"euro_efficiency":97,"mppt_efficiency":99.9,"battery_type":"LFP (LiFePO4)","battery_voltage":"160-800Vdc","battery_inputs":2,"max_charge_current":"50A+50A","max_discharge_current":"50A+50A","pv_charge_mode":"MPPT","max_pv_access_power":"59.8kW","pv_max_input_power":"47.84kW","mppt":2,"mppt_strings":"2 strings per MPPT","mppt_voltage_range":"150-850Vdc","mppt_best_voltage_range":"443-850Vdc","pv_start_up_voltage":"180Vdc","pv_min_input_voltage":"150Vdc","pv_max_input_voltage":"1000Vdc","rated_pv_input_voltage":"600Vdc","pv_max_input_current":"36A+36A","pv_max_short_circuit_current":"55A+55A","protections":"Integrated (PV/battery reverse polarity, lightning, insulation monitoring, residual current, output overcurrent/short circuit/overvoltage, anti-islanding, AC lightning)","surge_protection":"Type II (DC), Type II (AC)","overvoltage_category":"OVC II (DC), OVC III (AC)","grid_regulation":"NRS 097-2-1, VDE4105, EN50549-1, AS 4777.2, GB/T 34120, GB/T 34133, GB/T 34129","communication":"RS485, CAN","monitor":"WiFi/GPRS","ip_rating":"IP65","cooling":"Smart cooling","operating_temp":"-40~+60°C (>50°C derating)","operating_humidity":"0-95% (non-condensing)","altitude":"3000 m (>2000 m derating)","installation":"Wall-mounted","net_weight_kg":87.1,"gross_weight_kg":107.1,"dimensions":"940×582×340 mm","package_dimension":"1114×774×469 mm","warranty_years":10,"certification":"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2"}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE model = 'IVGM29KHP3G2');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity IVGM25KHP3G2 Three-Phase Hybrid Inverter 25kW',
  'Felicity IVGM25KHP3G2 Three-Phase Hybrid Inverter 25kW',
  NULL,
  'inverter', 'material', 'Felicity', 'IVGM25KHP3G2',
  '25 kW three-phase hybrid inverter / 160-800 Vdc battery / 2 MPPT / 50 kW PV access / IP65',
  '{"rated_kw":25,"phases":"Three phase (3L+N+PE)","topology":"3L+N+PE","phases_count":3,"rated_input_voltage":"220/380VAC, 230/400VAC (-20%~+15%)","input_freq_range":"45-55Hz / 55-65Hz","rated_power_battery_w":25000,"rated_power_pv_w":40000,"output_voltage":"220/380VAC, 230/400VAC (-20%~+15%)","output_freq":"50Hz/60Hz","waveform":"Pure sine wave","thdi":"<3% (at rated power)","power_factor":"0.8 leading to 0.8 lagging","dc_injection_current":"<0.5% In","transfer_time":"10 ms (UPS) / 20 ms (APL)","peak_power_va":37500,"peak_power_note":"1.5 times rated power, 10 s","rated_output_current":"36.3A","max_output_current":"39.9A","max_ac_input_output_power":"27.5kW","max_ac_passthrough_current":"200A","max_efficiency":97.6,"euro_efficiency":97,"mppt_efficiency":99.9,"battery_type":"LFP (LiFePO4)","battery_voltage":"160-800Vdc","battery_inputs":2,"max_charge_current":"50A+50A","max_discharge_current":"50A+50A","pv_charge_mode":"MPPT","max_pv_access_power":"50kW","pv_max_input_power":"40kW","mppt":2,"mppt_strings":"2 strings per MPPT","mppt_voltage_range":"150-850Vdc","mppt_best_voltage_range":"555-850Vdc","pv_start_up_voltage":"180Vdc","pv_min_input_voltage":"150Vdc","pv_max_input_voltage":"1000Vdc","rated_pv_input_voltage":"600Vdc","pv_max_input_current":"36A+36A","pv_max_short_circuit_current":"55A+55A","protections":"Integrated (PV/battery reverse polarity, lightning, insulation monitoring, residual current, output overcurrent/short circuit/overvoltage, anti-islanding, AC lightning)","surge_protection":"Type II (DC), Type II (AC)","overvoltage_category":"OVC II (DC), OVC III (AC)","grid_regulation":"NRS 097-2-1, VDE4105, EN50549-1, AS 4777.2, GB/T 34120, GB/T 34133, GB/T 34129","communication":"RS485, CAN","monitor":"WiFi/GPRS","ip_rating":"IP65","cooling":"Smart cooling","operating_temp":"-40~+60°C (>50°C derating)","operating_humidity":"0-95% (non-condensing)","altitude":"3000 m (>2000 m derating)","installation":"Wall-mounted","net_weight_kg":87.1,"gross_weight_kg":107.1,"dimensions":"940×582×340 mm","package_dimension":"1114×774×469 mm","warranty_years":10,"certification":"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2"}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE model = 'IVGM25KHP3G2');

-- 校准产品编码序号
INSERT INTO sys_sequences (name, period, seq_value)
SELECT 'product', 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) FROM products
ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value));
