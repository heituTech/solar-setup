-- Felicity IVGM 系列高功率三相高压混合逆变器（附录 I 续）
-- 型号：IVGM75KHP3G1 / IVGM80KHP3G1 / IVGM100KHP3G1 / IVGM125KHP3G1
-- 供应商：Felicity Solar（SUP0102）
-- 型号查重：按 model 去重，已存在则跳过，可重复执行
-- 编码按当前最大产品编号自动顺延

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity IVGM75KHP3G1 Three-Phase Hybrid Inverter 75kW',
  'Felicity IVGM75KHP3G1 Three-Phase Hybrid Inverter 75kW',
  NULL,
  'inverter', 'material', 'Felicity', 'IVGM75KHP3G1',
  '75 kW three-phase hybrid inverter / 160-950 Vdc battery / 8 MPPT / 150 kW DC input / IP66',
  '{"rated_kw":75,"phases":"Three phase (3L+N+PE)","topology":"3L+N+PE","phases_count":3,"rated_input_voltage":"220/380VAC, 230/400VAC (-20%~+15%)","input_freq_range":"45-55Hz / 55-65Hz","rated_power_battery_w":75000,"rated_power_pv_w":150000,"output_voltage":"220/380VAC, 230/400VAC (-20%~+15%)","output_freq":"50Hz/60Hz","waveform":"Pure sine wave","thdi":"<3% (at rated power)","power_factor":"0.8 leading to 0.8 lagging","dc_injection_current":"<0.5% In","peak_power_note":"1.5 times rated power, 10 s","rated_output_current":"108.7A","max_output_current":"119.6A","max_output_overcurrent_protection":"218A","max_ac_input_output_power":"82.5kVA","max_ac_passthrough_current":"270A","max_efficiency":98.8,"euro_efficiency":98.2,"mppt_efficiency":99.9,"battery_type":"LFP (LiFePO4)","battery_voltage":"160-950Vdc","battery_inputs":2,"max_charge_current":"120A+120A","max_discharge_current":"120A+120A","pv_charge_mode":"MPPT","pv_max_input_power":"150kW","pv_max_input_power_per_tracker":"18.75kW","mppt":8,"mppt_strings":"1 string per MPPT","mppt_voltage_range":"150-950Vdc","mppt_best_voltage_range":"416-950Vdc","pv_start_up_voltage":"180Vdc","pv_max_input_voltage":"1000Vdc","rated_pv_input_voltage":"600Vdc","pv_max_input_current":"8×45A","pv_max_short_circuit_current":"8×68A","protections":"Integrated (PV/battery reverse polarity, lightning, DC component detection, insulation monitoring, residual current, arc fault monitoring (optional), output overcurrent/short circuit/overvoltage, RCD, overheat, anti-islanding, AC lightning)","surge_protection":"Type II (DC), Type III (AC)","overvoltage_category":"OVC II (DC), OVC III (AC)","grid_regulation":"IEC 61727, IEC 62116, CEI 0-21, EN 50549, NRS 097, RD 140, UNE 217002, OVE-Richtlinie R25, G99, VDE-AR-N 4110","ip_rating":"IP66","cooling":"Smart cooling","operating_temp":"-40~+60°C (>45°C derating)","operating_humidity":"0-100% (non-condensing)","altitude":"4000 m","net_weight_kg":151.6,"gross_weight_kg":208.5,"dimensions":"1250×796×364 mm","package_dimension":"1410×970×652 mm","certification":"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2"}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE model = 'IVGM75KHP3G1');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity IVGM80KHP3G1 Three-Phase Hybrid Inverter 80kW',
  'Felicity IVGM80KHP3G1 Three-Phase Hybrid Inverter 80kW',
  NULL,
  'inverter', 'material', 'Felicity', 'IVGM80KHP3G1',
  '80 kW three-phase hybrid inverter / 160-950 Vdc battery / 8 MPPT / 160 kW DC input / IP66',
  '{"rated_kw":80,"phases":"Three phase (3L+N+PE)","topology":"3L+N+PE","phases_count":3,"rated_input_voltage":"220/380VAC, 230/400VAC (-20%~+15%)","input_freq_range":"45-55Hz / 55-65Hz","rated_power_battery_w":80000,"rated_power_pv_w":160000,"output_voltage":"220/380VAC, 230/400VAC (-20%~+15%)","output_freq":"50Hz/60Hz","waveform":"Pure sine wave","thdi":"<3% (at rated power)","power_factor":"0.8 leading to 0.8 lagging","dc_injection_current":"<0.5% In","peak_power_note":"1.5 times rated power, 10 s","rated_output_current":"116A","max_output_current":"127.5A","max_output_overcurrent_protection":"218A","max_ac_input_output_power":"88kVA","max_ac_passthrough_current":"270A","max_efficiency":98.8,"euro_efficiency":98.2,"mppt_efficiency":99.9,"battery_type":"LFP (LiFePO4)","battery_voltage":"160-950Vdc","battery_inputs":2,"max_charge_current":"120A+120A","max_discharge_current":"120A+120A","pv_charge_mode":"MPPT","pv_max_input_power":"160kW","pv_max_input_power_per_tracker":"20kW","mppt":8,"mppt_strings":"1 string per MPPT","mppt_voltage_range":"150-950Vdc","mppt_best_voltage_range":"444-950Vdc","pv_start_up_voltage":"180Vdc","pv_max_input_voltage":"1000Vdc","rated_pv_input_voltage":"600Vdc","pv_max_input_current":"8×45A","pv_max_short_circuit_current":"8×68A","protections":"Integrated (PV/battery reverse polarity, lightning, DC component detection, insulation monitoring, residual current, arc fault monitoring (optional), output overcurrent/short circuit/overvoltage, RCD, overheat, anti-islanding, AC lightning)","surge_protection":"Type II (DC), Type III (AC)","overvoltage_category":"OVC II (DC), OVC III (AC)","grid_regulation":"IEC 61727, IEC 62116, CEI 0-21, EN 50549, NRS 097, RD 140, UNE 217002, OVE-Richtlinie R25, G99, VDE-AR-N 4110","ip_rating":"IP66","cooling":"Smart cooling","operating_temp":"-40~+60°C (>45°C derating)","operating_humidity":"0-100% (non-condensing)","altitude":"4000 m","net_weight_kg":151.6,"gross_weight_kg":208.5,"dimensions":"1250×796×364 mm","package_dimension":"1410×970×652 mm","certification":"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2"}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE model = 'IVGM80KHP3G1');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity IVGM100KHP3G1 Three-Phase Hybrid Inverter 100kW',
  'Felicity IVGM100KHP3G1 Three-Phase Hybrid Inverter 100kW',
  NULL,
  'inverter', 'material', 'Felicity', 'IVGM100KHP3G1',
  '100 kW three-phase hybrid inverter / 160-950 Vdc battery / 10 MPPT / 200 kW DC input / IP66',
  '{"rated_kw":100,"phases":"Three phase (3L+N+PE)","topology":"3L+N+PE","phases_count":3,"rated_input_voltage":"220/380VAC, 230/400VAC (-20%~+15%)","input_freq_range":"45-55Hz / 55-65Hz","rated_power_battery_w":100000,"rated_power_pv_w":200000,"output_voltage":"220/380VAC, 230/400VAC (-20%~+15%)","output_freq":"50Hz/60Hz","waveform":"Pure sine wave","thdi":"<3% (at rated power)","power_factor":"0.8 leading to 0.8 lagging","dc_injection_current":"<0.5% In","peak_power_note":"1.5 times rated power, 10 s","rated_output_current":"145A","max_output_current":"159.4A","max_output_overcurrent_protection":"270A","max_ac_input_output_power":"110kVA","max_ac_passthrough_current":"270A","max_efficiency":98.8,"euro_efficiency":98.2,"mppt_efficiency":99.9,"battery_type":"LFP (LiFePO4)","battery_voltage":"160-950Vdc","battery_inputs":2,"max_charge_current":"120A+120A","max_discharge_current":"120A+120A","pv_charge_mode":"MPPT","pv_max_input_power":"200kW","pv_max_input_power_per_tracker":"20kW","mppt":10,"mppt_strings":"1 string per MPPT","mppt_voltage_range":"150-950Vdc","mppt_best_voltage_range":"444-950Vdc","pv_start_up_voltage":"180Vdc","pv_max_input_voltage":"1000Vdc","rated_pv_input_voltage":"600Vdc","pv_max_input_current":"10×45A","pv_max_short_circuit_current":"10×68A","protections":"Integrated (PV/battery reverse polarity, lightning, DC component detection, insulation monitoring, residual current, arc fault monitoring (optional), output overcurrent/short circuit/overvoltage, RCD, overheat, anti-islanding, AC lightning)","surge_protection":"Type II (DC), Type III (AC)","overvoltage_category":"OVC II (DC), OVC III (AC)","grid_regulation":"IEC 61727, IEC 62116, CEI 0-21, EN 50549, NRS 097, RD 140, UNE 217002, OVE-Richtlinie R25, G99, VDE-AR-N 4110","ip_rating":"IP66","cooling":"Smart cooling","operating_temp":"-40~+60°C (>45°C derating)","operating_humidity":"0-100% (non-condensing)","altitude":"4000 m","net_weight_kg":151.6,"gross_weight_kg":208.5,"dimensions":"1250×796×364 mm","package_dimension":"1410×970×652 mm","certification":"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2"}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE model = 'IVGM100KHP3G1');

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity IVGM125KHP3G1 Three-Phase Hybrid Inverter 125kW',
  'Felicity IVGM125KHP3G1 Three-Phase Hybrid Inverter 125kW',
  NULL,
  'inverter', 'material', 'Felicity', 'IVGM125KHP3G1',
  '125 kW three-phase hybrid inverter / 160-950 Vdc battery / 10 MPPT / 250 kW DC input / IP66',
  '{"rated_kw":125,"phases":"Three phase (3L+N+PE)","topology":"3L+N+PE","phases_count":3,"rated_input_voltage":"220/380VAC, 230/400VAC (-20%~+15%)","input_freq_range":"45-55Hz / 55-65Hz","rated_power_battery_w":125000,"rated_power_pv_w":250000,"output_voltage":"220/380VAC, 230/400VAC (-20%~+15%)","output_freq":"50Hz/60Hz","waveform":"Pure sine wave","thdi":"<3% (at rated power)","power_factor":"0.8 leading to 0.8 lagging","dc_injection_current":"<0.5% In","peak_power_note":"1.5 times rated power, 10 s","rated_output_current":"181.2A","max_output_current":"198.6A","max_output_overcurrent_protection":"270A","max_ac_input_output_power":"137kVA","max_ac_passthrough_current":"270A","max_efficiency":98.8,"euro_efficiency":98.2,"mppt_efficiency":99.9,"battery_type":"LFP (LiFePO4)","battery_voltage":"160-950Vdc","battery_inputs":2,"max_charge_current":"120A+120A","max_discharge_current":"120A+120A","pv_charge_mode":"MPPT","pv_max_input_power":"250kW","pv_max_input_power_per_tracker":"25kW","mppt":10,"mppt_strings":"1 string per MPPT","mppt_voltage_range":"150-950Vdc","mppt_best_voltage_range":"555-950Vdc","pv_start_up_voltage":"180Vdc","pv_max_input_voltage":"1000Vdc","rated_pv_input_voltage":"600Vdc","pv_max_input_current":"10×45A","pv_max_short_circuit_current":"10×68A","protections":"Integrated (PV/battery reverse polarity, lightning, DC component detection, insulation monitoring, residual current, arc fault monitoring (optional), output overcurrent/short circuit/overvoltage, RCD, overheat, anti-islanding, AC lightning)","surge_protection":"Type II (DC), Type III (AC)","overvoltage_category":"OVC II (DC), OVC III (AC)","grid_regulation":"IEC 61727, IEC 62116, CEI 0-21, EN 50549, NRS 097, RD 140, UNE 217002, OVE-Richtlinie R25, G99, VDE-AR-N 4110","ip_rating":"IP66","cooling":"Smart cooling","operating_temp":"-40~+60°C (>45°C derating)","operating_humidity":"0-100% (non-condensing)","altitude":"4000 m","net_weight_kg":151.6,"gross_weight_kg":208.5,"dimensions":"1250×796×364 mm","package_dimension":"1410×970×652 mm","certification":"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2"}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE model = 'IVGM125KHP3G1');

-- 校准产品编码序号
INSERT INTO sys_sequences (name, period, seq_value)
SELECT 'product', 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) FROM products
ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value));
