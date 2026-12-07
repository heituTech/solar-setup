-- Felicity FLH48100UG2 堆叠式高压储能电池（5.12kWh/模块）资料更新
-- 该型号已存在（PRD0114），本次按最新规格书更新名称、摘要与结构化参数
-- 供应商：Felicity Solar（SUP0102）

UPDATE products SET
  name = 'Felicity FLH48100UG2 Stackable High-Voltage Battery (5.12kWh/module)',
  name_en = 'Felicity FLH48100UG2 Stackable High-Voltage Battery (5.12kWh/module)',
  spec = '51.2 V/100 Ah module, 5–16 modules stacked (25.6–81.92 kWh) / 6000 cycles / IP20',
  spec_json = '{"capacity_kwh":5.12,"voltage":51.2,"capacity_ah":100,"battery_type":"LiFePO4","cycles":6000,"dod":"90%","recommended_current_a":50,"max_current_a":100,"module_options":[{"modules":5,"system_voltage":"256V","operating_voltage":"232-288V","system_energy_kwh":25.6,"usable_energy_kwh":23.04,"rated_dc_power_kw":25.6},{"modules":8,"system_voltage":"409.6V","operating_voltage":"371.2-460.8V","system_energy_kwh":40.96,"usable_energy_kwh":36.86,"rated_dc_power_kw":40.96},{"modules":12,"system_voltage":"614.4V","operating_voltage":"556.8-691.2V","system_energy_kwh":61.44,"usable_energy_kwh":55.3,"rated_dc_power_kw":61.44},{"modules":16,"system_voltage":"819.2V","operating_voltage":"742.4-921.6V","system_energy_kwh":81.92,"usable_energy_kwh":73.73,"rated_dc_power_kw":81.92}],"scalability":"5–16 modules stacked (25.6–81.92 kWh)","communication":"RS485 / CAN","protection_level":"IP20","charge_temp":"0~55°C","discharge_temp":"-20~55°C","storage_temp":"0~35°C","humidity":"5%–95%","altitude":"≤3000 m","display":"LED+LCD","installation":"Rack-mounted","protection":"Built-in smart BMS, breaker, fuse","warranty_years":10,"certification":"CE / IEC62619 / UN38.3","control_module_weight_kg":10.3,"control_module_package_weight_kg":16.7,"dimensions":"482.6×565×150mm（control module）","package_dimension":"687×562×269mm（control module）"}',
  supplier_id = (SELECT id FROM suppliers WHERE code = 'SUP0102' LIMIT 1),
  status = 'active'
WHERE model = 'FLH48100UG2';
