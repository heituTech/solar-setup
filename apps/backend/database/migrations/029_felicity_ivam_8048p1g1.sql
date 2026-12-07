-- Felicity IVAM 系列离网逆变器：IVAM8048P1G1（8kW）
-- 供应商：Felicity Solar（SUP0102）
-- 型号查重：IVAM8048P1G1 不存在时才录入，可重复执行
-- 编码按当前最大产品编号自动顺延

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity IVAM8048P1G1 Off-Grid Inverter 8kW',
  'Felicity IVAM8048P1G1 Off-Grid Inverter 8kW',
  NULL,
  'inverter', 'material', 'Felicity', 'IVAM8048P1G1',
  '8 kW off-grid inverter / 48 V / dual MPPT / 12800 W PV input / IP65',
  '{"rated_kw":8,"phases":"Single phase","topology":"L+N+PE","inverter_topology":"Non-isolated","rated_input_voltage":"230VAC","input_freq_range":"40-65Hz","rated_power_battery_w":8000,"rated_power_pv_w":12800,"output_voltage":"230VAC","output_freq":"50Hz/60Hz","waveform":"Pure sine wave","thdi":"<3%","transfer_time":"10 ms (UPS) / 20 ms (APL)","peak_power_va":16000,"rated_output_current":"34.8A","max_efficiency":97.6,"euro_efficiency":96.5,"mppt_efficiency":">99%","battery_type":"Lead-acid or Lithium-Ion","battery_voltage":"48Vdc","battery_voltage_range":"40-60Vdc","battery_inputs":1,"max_charge_current":"190A","max_discharge_current":"190A","li_ion_charging_strategy":"Self-adaptation to BMS","pv_charge_mode":"MPPT","max_pv_access_power":"16000W","pv_max_input_power":"12800W","mppt":2,"mppt_strings":"2 / 2+2","mppt_voltage_range":"90-425Vdc","mppt_best_voltage_range":"200-425Vdc","pv_start_up_voltage":"90V","pv_max_input_voltage":"500Vdc","pv_max_input_current":"27A+27A","pv_max_short_circuit_current":"40A+40A","rated_pv_input_voltage":"370V","max_backfeed_current":"0A","max_battery_charge_input_power":"8000W","grid_input_current":"50A","generator_input_current":"50A","grid_freq_range":"40-65Hz","afci":"Optional","surge_protection":"Type II (DC), Type II (AC)","overvoltage_category":"Category II (DC), Category III (AC)","display":"LCD+LED","communication":"RS485, CAN","monitor":"Wi-Fi/LAN (optional)","parallel":"Up to 12 units","ip_rating":"IP65","cooling":"Intelligent air cooling","operating_temp":"-40~+60°C (>45°C derating)","operating_humidity":"0-100%","altitude":"3000 m","noise":"Performance mode <50 dB; low-noise mode <46 dB","net_weight_kg":14.5,"gross_weight_kg":17.5,"dimensions":"456.5×363×183.2 mm","package_dimension":"552×447×270 mm","warranty_years":5,"certification":"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2"}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE model = 'IVAM8048P1G1');

-- 校准产品编码序号
INSERT INTO sys_sequences (name, period, seq_value)
SELECT 'product', 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) FROM products
ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value));
