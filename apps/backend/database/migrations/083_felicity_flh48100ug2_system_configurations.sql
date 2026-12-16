-- Felicity FLH48100UG2：补齐控制模块、电池模块关系及 M5-M16 十二档系统配置
-- 数据来源：用户提供的 FLH48100UG2 规格书；未提供价格，不修改成本价与售价
-- 保留 036/037 已录入的详细电气参数、电池模块与机架参数

UPDATE products
SET spec_json = JSON_SET(
  COALESCE(spec_json, JSON_OBJECT()),
  '$.battery_module_model', 'FLH48100UMG2',
  '$.control_module_model', 'FLH48100UCG2',
  '$.min_battery_modules', 5,
  '$.max_battery_modules', 16,
  '$.system_composition', '1 FLH48100UCG2 controller + 5-16 FLH48100UMG2 battery modules',
  '$.variants.control_module', JSON_OBJECT(
    'model', 'FLH48100UCG2',
    'dimensions', '482.6x565x150mm',
    'package_dimension', '687x562x269mm',
    'weight_kg', 10.3,
    'package_weight_kg', 16.7
  ),
  '$.system_configurations', JSON_ARRAY(
    JSON_OBJECT('mode', 'FLH48100UG2M5', 'battery_modules', 5, 'system_energy_kwh', 25.6, 'discharge_depth', '90%', 'composition', 'FLH48100UCG2*1 + FLH48100UMG2*5'),
    JSON_OBJECT('mode', 'FLH48100UG2M6', 'battery_modules', 6, 'system_energy_kwh', 30.72, 'discharge_depth', '90%', 'composition', 'FLH48100UCG2*1 + FLH48100UMG2*6'),
    JSON_OBJECT('mode', 'FLH48100UG2M7', 'battery_modules', 7, 'system_energy_kwh', 35.84, 'discharge_depth', '90%', 'composition', 'FLH48100UCG2*1 + FLH48100UMG2*7'),
    JSON_OBJECT('mode', 'FLH48100UG2M8', 'battery_modules', 8, 'system_energy_kwh', 40.96, 'discharge_depth', '90%', 'composition', 'FLH48100UCG2*1 + FLH48100UMG2*8'),
    JSON_OBJECT('mode', 'FLH48100UG2M9', 'battery_modules', 9, 'system_energy_kwh', 46.08, 'discharge_depth', '90%', 'composition', 'FLH48100UCG2*1 + FLH48100UMG2*9'),
    JSON_OBJECT('mode', 'FLH48100UG2M10', 'battery_modules', 10, 'system_energy_kwh', 51.2, 'discharge_depth', '90%', 'composition', 'FLH48100UCG2*1 + FLH48100UMG2*10'),
    JSON_OBJECT('mode', 'FLH48100UG2M11', 'battery_modules', 11, 'system_energy_kwh', 56.32, 'discharge_depth', '90%', 'composition', 'FLH48100UCG2*1 + FLH48100UMG2*11'),
    JSON_OBJECT('mode', 'FLH48100UG2M12', 'battery_modules', 12, 'system_energy_kwh', 61.44, 'discharge_depth', '90%', 'composition', 'FLH48100UCG2*1 + FLH48100UMG2*12'),
    JSON_OBJECT('mode', 'FLH48100UG2M13', 'battery_modules', 13, 'system_energy_kwh', 66.56, 'discharge_depth', '90%', 'composition', 'FLH48100UCG2*1 + FLH48100UMG2*13'),
    JSON_OBJECT('mode', 'FLH48100UG2M14', 'battery_modules', 14, 'system_energy_kwh', 71.68, 'discharge_depth', '90%', 'composition', 'FLH48100UCG2*1 + FLH48100UMG2*14'),
    JSON_OBJECT('mode', 'FLH48100UG2M15', 'battery_modules', 15, 'system_energy_kwh', 76.8, 'discharge_depth', '90%', 'composition', 'FLH48100UCG2*1 + FLH48100UMG2*15'),
    JSON_OBJECT('mode', 'FLH48100UG2M16', 'battery_modules', 16, 'system_energy_kwh', 81.92, 'discharge_depth', '90%', 'composition', 'FLH48100UCG2*1 + FLH48100UMG2*16')
  ),
  '$.configuration_note', 'Maximum 16 BMUs; confirm the inverter maximum supported voltage range before selecting the number of battery modules.'
)
WHERE brand = 'Felicity' AND model = 'FLH48100UG2';
