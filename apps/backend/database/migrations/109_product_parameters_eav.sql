-- 109：产品参数 EAV 体系（品类字典 + 参数定义 + 品类参数模板 + 产品参数值）
-- 1) 完整保留 products 现有字段与存量数据，不做任何列删除或数据覆盖
-- 2) 新增品类字典表、参数定义表、品类参数模板表、产品参数值表
-- 3) 将现有产品 spec_json 中已配置的品类参数迁移至 EAV，并校验品类模板绑定关系

CREATE TABLE IF NOT EXISTS product_categories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(64) NOT NULL,
  name VARCHAR(100) NOT NULL,
  name_en VARCHAR(100) NULL,
  name_km VARCHAR(100) NULL,
  sort_order INT NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_product_categories_code (code),
  KEY idx_product_categories_status_sort (status, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='产品品类字典（支持品类横向扩展）';

CREATE TABLE IF NOT EXISTS product_parameter_definitions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(80) NOT NULL COMMENT '参数唯一标识',
  spec_key VARCHAR(80) NULL COMMENT '兼容 products.spec_json 的字段键',
  name VARCHAR(160) NOT NULL COMMENT '参数名称',
  name_en VARCHAR(160) NULL,
  name_km VARCHAR(160) NULL,
  data_type VARCHAR(20) NOT NULL DEFAULT 'text' COMMENT 'text/number/select/boolean',
  unit VARCHAR(30) NULL COMMENT '单位',
  validation_rules JSON NULL COMMENT '校验规则：min/max/minLength/maxLength/pattern/options/integer',
  is_required TINYINT(1) NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  description VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_param_def_code (code),
  KEY idx_param_def_status_sort (status, sort_order),
  KEY idx_param_def_spec_key (spec_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='参数定义表（元数据）';

CREATE TABLE IF NOT EXISTS category_parameter_templates (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  category_id BIGINT UNSIGNED NOT NULL COMMENT '品类ID',
  parameter_id BIGINT UNSIGNED NOT NULL COMMENT '参数定义ID',
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_cat_param_template (category_id, parameter_id),
  KEY idx_cat_param_template_param (parameter_id),
  CONSTRAINT fk_cat_param_template_category FOREIGN KEY (category_id) REFERENCES product_categories (id) ON DELETE CASCADE,
  CONSTRAINT fk_cat_param_template_param FOREIGN KEY (parameter_id) REFERENCES product_parameter_definitions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='品类参数模板：品类与参数绑定关系';

CREATE TABLE IF NOT EXISTS product_parameter_values (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id BIGINT UNSIGNED NOT NULL COMMENT '产品ID',
  parameter_id BIGINT UNSIGNED NOT NULL COMMENT '参数定义ID',
  value_text TEXT NOT NULL COMMENT '参数值（按定义类型校验后存储）',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_product_param_value (product_id, parameter_id),
  KEY idx_product_param_value_param (parameter_id),
  KEY idx_product_param_value_search (parameter_id, value_text(191)),
  CONSTRAINT fk_product_param_value_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE,
  CONSTRAINT fk_product_param_value_param FOREIGN KEY (parameter_id) REFERENCES product_parameter_definitions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='产品参数值表（EAV）';

-- 品类字典初始化（与现有产品及主数据分类保持一致）
INSERT INTO product_categories (code, name, name_en, sort_order) VALUES
('module', '光伏组件', 'PV Modules', 10),
('inverter', '逆变器', 'Inverters', 20),
('battery', '电池', 'Batteries', 30),
('bracket', '支架', 'Brackets', 40),
('cable', '线缆', 'Cables', 50),
('distribution_box', '配电箱', 'Distribution Boxes', 60),
('package', '套餐', 'Packages', 70),
('combination', '产品组合', 'Combinations', 80),
('other', '其他', 'Others', 90)
ON DUPLICATE KEY UPDATE name = VALUES(name), name_en = VALUES(name_en), sort_order = VALUES(sort_order);

-- 兼容历史/未来新增的分类：若 products 中存在未登记品类，自动补充品类字典
INSERT IGNORE INTO product_categories (code, name, sort_order)
SELECT DISTINCT category, category, 100 FROM products
WHERE category IS NOT NULL AND category <> '';

-- 参数定义初始化：按现有结构化规格配置生成，code 唯一且与品类模板绑定
INSERT INTO product_parameter_definitions (code, spec_key, name, data_type, sort_order, status) VALUES
('module__power_w', 'power_w', '功率(W)', 'number', 0, 'active'),
('module__efficiency', 'efficiency', '效率(%)', 'number', 10, 'active'),
('module__width_mm', 'width_mm', '宽度(mm)', 'number', 20, 'active'),
('module__height_mm', 'height_mm', '高度(mm)', 'number', 30, 'active'),
('module__weight_kg', 'weight_kg', '重量(kg)', 'number', 40, 'active'),
('module__thickness_mm', 'thickness_mm', '厚度(mm)', 'number', 50, 'active'),
('module__cell_type', 'cell_type', '电池片类型', 'text', 60, 'active'),
('module__cells', 'cells', '电池片数', 'number', 70, 'active'),
('module__vmp_v', 'vmp_v', '工作电压 Vmp(V)', 'number', 80, 'active'),
('module__imp_a', 'imp_a', '工作电流 Imp(A)', 'number', 90, 'active'),
('module__voc_v', 'voc_v', '开路电压 Voc(V)', 'number', 100, 'active'),
('module__isc_a', 'isc_a', '短路电流 Isc(A)', 'number', 110, 'active'),
('module__noct_power_w', 'noct_power_w', 'NOCT 最大功率(W)', 'number', 120, 'active'),
('module__noct_vmp_v', 'noct_vmp_v', 'NOCT 工作电压(V)', 'number', 130, 'active'),
('module__noct_imp_a', 'noct_imp_a', 'NOCT 工作电流(A)', 'number', 140, 'active'),
('module__noct_voc_v', 'noct_voc_v', 'NOCT 开路电压(V)', 'number', 150, 'active'),
('module__noct_isc_a', 'noct_isc_a', 'NOCT 短路电流(A)', 'number', 160, 'active'),
('module__max_system_voltage', 'max_system_voltage', '最大系统电压', 'text', 170, 'active'),
('module__max_series_fuse', 'max_series_fuse', '最大串联熔丝', 'text', 180, 'active'),
('module__operating_temp', 'operating_temp', '工作温度', 'text', 190, 'active'),
('module__bifacial_power_w', 'bifacial_power_w', '双面增益功率(W)', 'number', 200, 'active'),
('module__bifacial_vmp_v', 'bifacial_vmp_v', '双面工作电压(V)', 'number', 210, 'active'),
('module__bifacial_imp_a', 'bifacial_imp_a', '双面工作电流(A)', 'number', 220, 'active'),
('module__bifacial_voc_v', 'bifacial_voc_v', '双面开路电压(V)', 'number', 230, 'active'),
('module__bifacial_isc_a', 'bifacial_isc_a', '双面短路电流(A)', 'number', 240, 'active'),
('module__bifaciality', 'bifaciality', '双面率', 'text', 250, 'active'),
('module__front_glass', 'front_glass', '前板玻璃', 'text', 260, 'active'),
('module__back_glass', 'back_glass', '背板玻璃', 'text', 270, 'active'),
('module__frame', 'frame', '边框', 'text', 280, 'active'),
('module__junction_box', 'junction_box', '接线盒', 'text', 290, 'active'),
('module__cable', 'cable', '线缆', 'text', 300, 'active'),
('module__bypass_diodes', 'bypass_diodes', '旁路二极管', 'number', 310, 'active'),
('module__wind_snow_load', 'wind_snow_load', '风/雪载荷', 'text', 320, 'active'),
('module__connector', 'connector', '连接器', 'text', 330, 'active'),
('module__packing', 'packing', '包装', 'text', 340, 'active'),
('module__warranty_years', 'warranty_years', '质保(年)', 'number', 350, 'active'),
('inverter__rated_kw', 'rated_kw', '额定功率(kW)', 'number', 0, 'active'),
('inverter__phases', 'phases', '相数', 'text', 10, 'active'),
('inverter__mppt', 'mppt', 'MPPT 路数', 'number', 20, 'active'),
('inverter__topology', 'topology', '输入制式', 'text', 30, 'active'),
('inverter__rated_input_voltage', 'rated_input_voltage', '额定输入电压', 'text', 40, 'active'),
('inverter__input_voltage_range', 'input_voltage_range', '输入电压范围', 'text', 50, 'active'),
('inverter__input_freq_range', 'input_freq_range', '输入频率范围', 'text', 60, 'active'),
('inverter__rated_power_battery_w', 'rated_power_battery_w', '电池逆变功率(W)', 'number', 70, 'active'),
('inverter__rated_power_pv_w', 'rated_power_pv_w', '光伏逆变功率(W)', 'number', 80, 'active'),
('inverter__output_voltage', 'output_voltage', '输出电压', 'text', 90, 'active'),
('inverter__output_freq', 'output_freq', '输出频率', 'text', 100, 'active'),
('inverter__waveform', 'waveform', '波形', 'text', 110, 'active'),
('inverter__transfer_time', 'transfer_time', '切换时间', 'text', 120, 'active'),
('inverter__peak_power_va', 'peak_power_va', '峰值功率(VA)', 'number', 130, 'active'),
('inverter__overload', 'overload', '过载能力', 'text', 140, 'active'),
('inverter__grid_output_voltage', 'grid_output_voltage', '并网输出电压', 'text', 150, 'active'),
('inverter__grid_voltage_range', 'grid_voltage_range', '馈入电网电压范围', 'text', 160, 'active'),
('inverter__grid_freq_range', 'grid_freq_range', '馈入电网频率范围', 'text', 170, 'active'),
('inverter__rated_output_current', 'rated_output_current', '标称输出电流', 'text', 180, 'active'),
('inverter__power_factor', 'power_factor', '功率因数', 'text', 190, 'active'),
('inverter__max_efficiency', 'max_efficiency', '最大转换效率(%)', 'number', 200, 'active'),
('inverter__battery_voltage', 'battery_voltage', '电池额定电压', 'text', 210, 'active'),
('inverter__bulk_charge_voltage', 'bulk_charge_voltage', '恒压充电电压', 'text', 220, 'active'),
('inverter__float_charge_voltage', 'float_charge_voltage', '浮充充电电压', 'text', 230, 'active'),
('inverter__pv_charge_mode', 'pv_charge_mode', 'PV 充电方式', 'text', 240, 'active'),
('inverter__pv_max_input_power', 'pv_max_input_power', 'PV 最大输入功率', 'text', 250, 'active'),
('inverter__mppt_voltage_range', 'mppt_voltage_range', 'MPPT 输入电压范围', 'text', 260, 'active'),
('inverter__mppt_best_voltage_range', 'mppt_best_voltage_range', '最佳 Vmp 工作范围', 'text', 270, 'active'),
('inverter__pv_max_input_voltage', 'pv_max_input_voltage', '最大 PV 输入电压', 'text', 280, 'active'),
('inverter__pv_max_input_current', 'pv_max_input_current', '最大 PV 输入电流', 'text', 290, 'active'),
('inverter__pv_max_charge_current', 'pv_max_charge_current', '最大 PV 充电电流', 'text', 300, 'active'),
('inverter__grid_max_charge_current', 'grid_max_charge_current', '最大市电充电电流', 'text', 310, 'active'),
('inverter__max_charge_current', 'max_charge_current', '最大充电电流', 'text', 320, 'active'),
('inverter__lcd', 'lcd', 'LCD 显示', 'text', 330, 'active'),
('inverter__rs232', 'rs232', 'RS232', 'text', 340, 'active'),
('inverter__comm_slot', 'comm_slot', '扩展插槽通讯接口', 'text', 350, 'active'),
('inverter__parallel', 'parallel', '并机接口', 'text', 360, 'active'),
('inverter__operating_temp', 'operating_temp', '运行环境温度', 'text', 370, 'active'),
('inverter__operating_humidity', 'operating_humidity', '运行环境湿度', 'text', 380, 'active'),
('inverter__storage_temp', 'storage_temp', '储存温度', 'text', 390, 'active'),
('inverter__altitude', 'altitude', '海拔', 'text', 400, 'active'),
('inverter__noise', 'noise', '噪音', 'text', 410, 'active'),
('inverter__certification', 'certification', '标准认证', 'text', 420, 'active'),
('battery__capacity_kwh', 'capacity_kwh', '容量(kWh)', 'number', 0, 'active'),
('battery__voltage', 'voltage', '电压(V)', 'number', 10, 'active'),
('battery__cycles', 'cycles', '循环次数', 'number', 20, 'active'),
('battery__battery_type', 'battery_type', '电池类型', 'text', 30, 'active'),
('battery__operating_voltage', 'operating_voltage', '工作电压', 'text', 40, 'active'),
('battery__max_current_a', 'max_current_a', '最大充放电电流(A)', 'number', 50, 'active'),
('battery__peak_current_a', 'peak_current_a', '峰值电流(15s)(A)', 'number', 60, 'active'),
('battery__max_power_w', 'max_power_w', '最大充放电功率(W)', 'number', 70, 'active'),
('battery__dod', 'dod', '放电深度(DOD)', 'text', 80, 'active'),
('battery__scalability', 'scalability', '可扩展性', 'text', 90, 'active'),
('battery__communication', 'communication', '通讯接口', 'text', 100, 'active'),
('battery__protection_level', 'protection_level', '防护等级', 'text', 110, 'active'),
('battery__charge_temp', 'charge_temp', '充电温度', 'text', 120, 'active'),
('battery__discharge_temp', 'discharge_temp', '放电温度', 'text', 130, 'active'),
('battery__display', 'display', '显示', 'text', 140, 'active'),
('battery__installation', 'installation', '安装方式', 'text', 150, 'active'),
('battery__protection', 'protection', '保护功能', 'text', 160, 'active'),
('battery__warranty_years', 'warranty_years', '质保(年)', 'number', 170, 'active'),
('battery__net_weight_kg', 'net_weight_kg', '净重(kg)', 'number', 180, 'active'),
('battery__gross_weight_kg', 'gross_weight_kg', '毛重(kg)', 'number', 190, 'active'),
('battery__dimensions', 'dimensions', '产品尺寸', 'text', 200, 'active'),
('battery__package_dimension', 'package_dimension', '包装尺寸', 'text', 210, 'active'),
('battery__charge_voltage', 'charge_voltage', '最大充电电压', 'text', 220, 'active'),
('battery__float_voltage', 'float_voltage', '浮充电压', 'text', 230, 'active'),
('battery__cut_off_voltage', 'cut_off_voltage', '截止电压', 'text', 240, 'active'),
('bracket__material', 'material', '材质', 'text', 0, 'active'),
('bracket__thickness_mm', 'thickness_mm', '厚度(mm)', 'number', 10, 'active'),
('cable__section_mm2', 'section_mm2', '截面积(mm²)', 'number', 0, 'active'),
('cable__voltage', 'voltage', '耐压(V)', 'number', 10, 'active'),
('distribution_box__rated_kw', 'rated_kw', '额定功率(kW)', 'number', 0, 'active'),
('distribution_box__ip', 'ip', '防护等级', 'text', 10, 'active')
ON DUPLICATE KEY UPDATE name = VALUES(name), spec_key = VALUES(spec_key), data_type = VALUES(data_type), sort_order = VALUES(sort_order);

-- 品类参数模板初始化：每个品类绑定其专属允许参数集合
INSERT IGNORE INTO category_parameter_templates (category_id, parameter_id, sort_order)
SELECT c.id, d.id, tpl.sort_order
FROM (
  SELECT 'module' AS category_code, 'module__power_w' AS param_code, 0 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__efficiency' AS param_code, 10 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__width_mm' AS param_code, 20 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__height_mm' AS param_code, 30 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__weight_kg' AS param_code, 40 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__thickness_mm' AS param_code, 50 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__cell_type' AS param_code, 60 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__cells' AS param_code, 70 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__vmp_v' AS param_code, 80 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__imp_a' AS param_code, 90 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__voc_v' AS param_code, 100 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__isc_a' AS param_code, 110 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__noct_power_w' AS param_code, 120 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__noct_vmp_v' AS param_code, 130 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__noct_imp_a' AS param_code, 140 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__noct_voc_v' AS param_code, 150 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__noct_isc_a' AS param_code, 160 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__max_system_voltage' AS param_code, 170 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__max_series_fuse' AS param_code, 180 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__operating_temp' AS param_code, 190 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__bifacial_power_w' AS param_code, 200 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__bifacial_vmp_v' AS param_code, 210 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__bifacial_imp_a' AS param_code, 220 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__bifacial_voc_v' AS param_code, 230 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__bifacial_isc_a' AS param_code, 240 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__bifaciality' AS param_code, 250 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__front_glass' AS param_code, 260 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__back_glass' AS param_code, 270 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__frame' AS param_code, 280 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__junction_box' AS param_code, 290 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__cable' AS param_code, 300 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__bypass_diodes' AS param_code, 310 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__wind_snow_load' AS param_code, 320 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__connector' AS param_code, 330 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__packing' AS param_code, 340 AS sort_order UNION ALL
  SELECT 'module' AS category_code, 'module__warranty_years' AS param_code, 350 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__rated_kw' AS param_code, 0 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__phases' AS param_code, 10 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__mppt' AS param_code, 20 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__topology' AS param_code, 30 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__rated_input_voltage' AS param_code, 40 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__input_voltage_range' AS param_code, 50 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__input_freq_range' AS param_code, 60 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__rated_power_battery_w' AS param_code, 70 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__rated_power_pv_w' AS param_code, 80 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__output_voltage' AS param_code, 90 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__output_freq' AS param_code, 100 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__waveform' AS param_code, 110 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__transfer_time' AS param_code, 120 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__peak_power_va' AS param_code, 130 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__overload' AS param_code, 140 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__grid_output_voltage' AS param_code, 150 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__grid_voltage_range' AS param_code, 160 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__grid_freq_range' AS param_code, 170 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__rated_output_current' AS param_code, 180 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__power_factor' AS param_code, 190 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__max_efficiency' AS param_code, 200 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__battery_voltage' AS param_code, 210 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__bulk_charge_voltage' AS param_code, 220 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__float_charge_voltage' AS param_code, 230 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__pv_charge_mode' AS param_code, 240 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__pv_max_input_power' AS param_code, 250 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__mppt_voltage_range' AS param_code, 260 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__mppt_best_voltage_range' AS param_code, 270 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__pv_max_input_voltage' AS param_code, 280 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__pv_max_input_current' AS param_code, 290 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__pv_max_charge_current' AS param_code, 300 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__grid_max_charge_current' AS param_code, 310 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__max_charge_current' AS param_code, 320 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__lcd' AS param_code, 330 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__rs232' AS param_code, 340 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__comm_slot' AS param_code, 350 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__parallel' AS param_code, 360 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__operating_temp' AS param_code, 370 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__operating_humidity' AS param_code, 380 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__storage_temp' AS param_code, 390 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__altitude' AS param_code, 400 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__noise' AS param_code, 410 AS sort_order UNION ALL
  SELECT 'inverter' AS category_code, 'inverter__certification' AS param_code, 420 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__capacity_kwh' AS param_code, 0 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__voltage' AS param_code, 10 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__cycles' AS param_code, 20 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__battery_type' AS param_code, 30 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__operating_voltage' AS param_code, 40 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__max_current_a' AS param_code, 50 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__peak_current_a' AS param_code, 60 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__max_power_w' AS param_code, 70 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__dod' AS param_code, 80 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__scalability' AS param_code, 90 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__communication' AS param_code, 100 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__protection_level' AS param_code, 110 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__charge_temp' AS param_code, 120 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__discharge_temp' AS param_code, 130 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__display' AS param_code, 140 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__installation' AS param_code, 150 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__protection' AS param_code, 160 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__warranty_years' AS param_code, 170 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__net_weight_kg' AS param_code, 180 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__gross_weight_kg' AS param_code, 190 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__dimensions' AS param_code, 200 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__package_dimension' AS param_code, 210 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__charge_voltage' AS param_code, 220 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__float_voltage' AS param_code, 230 AS sort_order UNION ALL
  SELECT 'battery' AS category_code, 'battery__cut_off_voltage' AS param_code, 240 AS sort_order UNION ALL
  SELECT 'bracket' AS category_code, 'bracket__material' AS param_code, 0 AS sort_order UNION ALL
  SELECT 'bracket' AS category_code, 'bracket__thickness_mm' AS param_code, 10 AS sort_order UNION ALL
  SELECT 'cable' AS category_code, 'cable__section_mm2' AS param_code, 0 AS sort_order UNION ALL
  SELECT 'cable' AS category_code, 'cable__voltage' AS param_code, 10 AS sort_order UNION ALL
  SELECT 'distribution_box' AS category_code, 'distribution_box__rated_kw' AS param_code, 0 AS sort_order UNION ALL
  SELECT 'distribution_box' AS category_code, 'distribution_box__ip' AS param_code, 10 AS sort_order
) tpl
JOIN product_categories c ON c.code = tpl.category_code
JOIN product_parameter_definitions d ON d.code = tpl.param_code;

-- 数据迁移：将现有产品 spec_json 中属于当前品类模板的存量参数值写入 EAV
-- 未被模板绑定的历史扩展字段保持 spec_json 原样不动，确保不丢失任何存量数据
INSERT INTO product_parameter_values (product_id, parameter_id, value_text)
SELECT p.id, d.id, TRIM(JSON_UNQUOTE(JSON_EXTRACT(p.spec_json, CONCAT('$.', d.spec_key))))
FROM products p
JOIN product_categories c ON c.code = p.category
JOIN category_parameter_templates t ON t.category_id = c.id
JOIN product_parameter_definitions d ON d.id = t.parameter_id
WHERE p.spec_json IS NOT NULL
  AND d.spec_key IS NOT NULL
  AND JSON_CONTAINS_PATH(p.spec_json, 'one', CONCAT('$.', d.spec_key))
  AND JSON_TYPE(JSON_EXTRACT(p.spec_json, CONCAT('$.', d.spec_key))) <> 'NULL'
  AND TRIM(JSON_UNQUOTE(JSON_EXTRACT(p.spec_json, CONCAT('$.', d.spec_key)))) <> ''
ON DUPLICATE KEY UPDATE value_text = VALUES(value_text);
