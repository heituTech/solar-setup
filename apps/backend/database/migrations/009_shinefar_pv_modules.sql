-- Shinefar SF-M18/G144 光伏组件产品目录
-- 依据厂商规格书录入 4 款功率型号：580W / 585W / 595W / 600W
-- 规格参数写入 products.spec_json，供 PDM 展示与编辑
-- 幂等：按产品编码去重，可重复执行

INSERT IGNORE INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, status)
VALUES
(
  'PRD0105',
  'Shinefar SF-M18/G144 双玻组件 580W',
  'Shinefar SF-M18/G144 Bifacial Module 580W',
  'ផ្ទាំងសូឡា Shinefar SF-M18/G144 580W',
  'module', 'material', 'Shinefar', 'SF-M18/G144580',
  '580W 单晶双玻 132片 / 效率 22.45% / 2278×1134×30mm / 双面率10%',
  '{"power_w":580,"efficiency":22.45,"width_mm":1134,"height_mm":2278,"thickness_mm":30,"weight_kg":31.5,"cell_type":"单晶 182±1.5×99.5±1.5","cells":132,"vmp_v":40.42,"imp_a":14.35,"voc_v":48.18,"isc_a":15.21,"noct_power_w":437,"noct_vmp_v":37.84,"noct_imp_a":11.55,"noct_voc_v":45.48,"noct_isc_a":12.29,"max_system_voltage":"1500V DC","max_series_fuse":"25A","operating_temp":"-40~+85°C","bifacial_power_w":643,"bifacial_vmp_v":40.42,"bifacial_imp_a":15.9,"bifacial_voc_v":48.18,"bifacial_isc_a":16.85,"bifaciality":"10%","front_glass":"高透太阳能玻璃 2.0mm","back_glass":"热强化玻璃 2.0mm","frame":"阳极氧化铝合金（可定制颜色）","junction_box":"IP68","cable":"4.0mm²，300mm","bypass_diodes":3,"wind_snow_load":"2400Pa/5400Pa","connector":"MC4 兼容","packing":"37片/托盘，740片/40HQ"}',
  'pcs', 0, 0, 'active'
),
(
  'PRD0106',
  'Shinefar SF-M18/G144 双玻组件 585W',
  'Shinefar SF-M18/G144 Bifacial Module 585W',
  'ផ្ទាំងសូឡា Shinefar SF-M18/G144 585W',
  'module', 'material', 'Shinefar', 'SF-M18/G144585',
  '585W 单晶双玻 132片 / 效率 22.65% / 2278×1134×30mm / 双面率10%',
  '{"power_w":585,"efficiency":22.65,"width_mm":1134,"height_mm":2278,"thickness_mm":30,"weight_kg":31.5,"cell_type":"单晶 182±1.5×99.5±1.5","cells":132,"vmp_v":40.63,"imp_a":14.4,"voc_v":48.38,"isc_a":15.26,"noct_power_w":441,"noct_vmp_v":38.03,"noct_imp_a":11.59,"noct_voc_v":45.67,"noct_isc_a":12.33,"max_system_voltage":"1500V DC","max_series_fuse":"25A","operating_temp":"-40~+85°C","bifacial_power_w":648,"bifacial_vmp_v":40.63,"bifacial_imp_a":15.96,"bifacial_voc_v":48.38,"bifacial_isc_a":16.91,"bifaciality":"10%","front_glass":"高透太阳能玻璃 2.0mm","back_glass":"热强化玻璃 2.0mm","frame":"阳极氧化铝合金（可定制颜色）","junction_box":"IP68","cable":"4.0mm²，300mm","bypass_diodes":3,"wind_snow_load":"2400Pa/5400Pa","connector":"MC4 兼容","packing":"37片/托盘，740片/40HQ"}',
  'pcs', 0, 0, 'active'
),
(
  'PRD0107',
  'Shinefar SF-M18/G144 双玻组件 595W',
  'Shinefar SF-M18/G144 Bifacial Module 595W',
  'ផ្ទាំងសូឡា Shinefar SF-M18/G144 595W',
  'module', 'material', 'Shinefar', 'SF-M18/G144595',
  '595W 单晶双玻 132片 / 效率 23.03% / 2278×1134×30mm / 双面率10%',
  '{"power_w":595,"efficiency":23.03,"width_mm":1134,"height_mm":2278,"thickness_mm":30,"weight_kg":31.5,"cell_type":"单晶 182±1.5×99.5±1.5","cells":132,"vmp_v":41.03,"imp_a":14.5,"voc_v":48.78,"isc_a":15.4,"noct_power_w":448,"noct_vmp_v":38.41,"noct_imp_a":11.67,"noct_voc_v":46.04,"noct_isc_a":12.44,"max_system_voltage":"1500V DC","max_series_fuse":"25A","operating_temp":"-40~+85°C","bifacial_power_w":659,"bifacial_vmp_v":41.03,"bifacial_imp_a":16.07,"bifacial_voc_v":48.78,"bifacial_isc_a":17.06,"bifaciality":"10%","front_glass":"高透太阳能玻璃 2.0mm","back_glass":"热强化玻璃 2.0mm","frame":"阳极氧化铝合金（可定制颜色）","junction_box":"IP68","cable":"4.0mm²，300mm","bypass_diodes":3,"wind_snow_load":"2400Pa/5400Pa","connector":"MC4 兼容","packing":"37片/托盘，740片/40HQ"}',
  'pcs', 0, 0, 'active'
),
(
  'PRD0108',
  'Shinefar SF-M18/G144 双玻组件 600W',
  'Shinefar SF-M18/G144 Bifacial Module 600W',
  'ផ្ទាំងសូឡា Shinefar SF-M18/G144 600W',
  'module', 'material', 'Shinefar', 'SF-M18/G144600',
  '600W 单晶双玻 132片 / 效率 23.23% / 2278×1134×30mm / 双面率10%',
  '{"power_w":600,"efficiency":23.23,"width_mm":1134,"height_mm":2278,"thickness_mm":30,"weight_kg":31.5,"cell_type":"单晶 182±1.5×99.5±1.5","cells":132,"vmp_v":41.23,"imp_a":14.55,"voc_v":48.98,"isc_a":15.47,"noct_power_w":452,"noct_vmp_v":38.6,"noct_imp_a":11.71,"noct_voc_v":46.23,"noct_isc_a":12.5,"max_system_voltage":"1500V DC","max_series_fuse":"25A","operating_temp":"-40~+85°C","bifacial_power_w":665,"bifacial_vmp_v":41.23,"bifacial_imp_a":16.12,"bifacial_voc_v":48.98,"bifacial_isc_a":17.14,"bifaciality":"10%","front_glass":"高透太阳能玻璃 2.0mm","back_glass":"热强化玻璃 2.0mm","frame":"阳极氧化铝合金（可定制颜色）","junction_box":"IP68","cable":"4.0mm²，300mm","bypass_diodes":3,"wind_snow_load":"2400Pa/5400Pa","connector":"MC4 兼容","packing":"37片/托盘，740片/40HQ"}',
  'pcs', 0, 0, 'active'
);

-- 校准产品编码序号，避免后续界面新增产品编码冲突
INSERT INTO sys_sequences (name, period, seq_value)
SELECT 'product', 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) FROM products
ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value));
