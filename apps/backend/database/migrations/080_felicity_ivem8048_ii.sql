-- Felicity IVEM 系列离网逆变器：IVEM8048-II（8kW）
-- 供应商：Felicity Solar（SUP0102）
-- 来源：供应商规格书（2026.12）+ 价格表 Installer Only（成本 $480）
-- 定价规则：售价 = 成本 / 0.7（毛利率 30%，同 024 迁移）→ 685.71
-- 型号查重：IVEM8048-II 不存在时才录入，可重复执行
-- 编码按当前最大产品编号自动顺延

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'Felicity IVEM8048-II 离网逆变器 8kW',
  'Felicity IVEM8048-II Off-Grid Inverter 8kW',
  NULL,
  'inverter', 'material', 'Felicity', 'IVEM8048-II',
  '8 kW off-grid inverter / 48 V / MPPT / 10000 W PV input / parallel up to 6 units',
  '{"rated_power_va":8000,"rated_power_w":8000,"battery_voltage":"48Vdc","output_voltage":"230Vac±5%","output_freq":"50Hz/60Hz±0.3Hz (adjustable)","waveform":"Pure sine wave","peak_efficiency":94.5,"line_mode_efficiency":">95%","surge_rating":"2× rated power for 5s","overload_protection":"5s@≥150% load; 10s@105%~150% load","parallel":"Up to 6 units","transfer_time":"10ms (UPS) / 20ms (Appliances); parallel 50ms","pass_through_without_battery":true,"max_bypass_overload_current":"53A","nominal_input_voltage":"230Vac","ac_input_voltage_range":"90-280Vac","input_freq":"50Hz/60Hz (auto detection)","low_line_disconnect":"170Vac±7V (UPS) / 90Vac±7V (Appliances)","high_line_disconnect":"280Vac±7V","max_ac_input_voltage":"280Vac","pv_charge_mode":"MPPT","pv_max_input_voltage":"500Vdc","pv_voltage_working_range":"90-450Vdc","pv_max_input_power":"10000W (5000W for single PV)","pv_max_input_current":"20A×2 (max 40A)","pv_min_startup_voltage":"100V","max_solar_charging_current":"150A","max_utility_charge_current":"150A (adjustable 10-150A, step 1A)","max_charge_current_pv_grid_gen":"150A","max_inverter_rectifier_current":"40A/8000W","max_smart_load_output_current":"40A","charge_algorithm":"Three stage: Boost CC -> Boost CV -> Float","battery_type_setting":"AGM 56.4V/54V; Flooded 58.4V/54V; Self-defined/Lithium adjustable up to 60V","cold_start_voltage":"46V","low_battery_alarm":"45.0V (<50% load) / 44.0V (≥50% load)","low_battery_shutdown":"43.0V (<50% load) / 42.0V (≥50% load)","high_dc_alarm_fault":"62V±0.4V (recovery 56.4V±0.4V)","capable_starting_electric_motor":true,"operating_temp":"-10~+50°C","storage_temp":"-15~+60°C","net_weight_kg":23.7,"dimensions":"607×464×141 mm","package_dimension":"712×582×259 mm"}',
  'pcs', 685.71, 480.00,
  (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE model = 'IVEM8048-II');

-- 校准产品编码序号
INSERT INTO sys_sequences (name, period, seq_value)
SELECT 'product', 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) FROM products
ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value));
