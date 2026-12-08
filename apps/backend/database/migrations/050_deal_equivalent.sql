-- 成交当量引擎：门店月度目标支持「装机当量 / 营收当量」两种折算模式
-- 1) 门店月度目标增加折算模式
-- 2) 当量折算全局配置（3.6kW 全包基准售价、业务类型系数）
-- 3) 销售单增加「零散小件计入成交当量」开关（默认不计入）

ALTER TABLE store_monthly_targets
  ADD COLUMN equivalent_mode ENUM('capacity','revenue') NOT NULL DEFAULT 'capacity' AFTER target_tier;

CREATE TABLE IF NOT EXISTS equivalent_settings (
  id TINYINT UNSIGNED NOT NULL DEFAULT 1,
  base_price_3_6kw DECIMAL(14,2) NOT NULL DEFAULT 3600.00,
  residential_coefficient DECIMAL(8,3) NOT NULL DEFAULT 1.000,
  commercial_coefficient DECIMAL(8,3) NOT NULL DEFAULT 1.200,
  updated_by BIGINT UNSIGNED NULL,
  updated_by_name VARCHAR(80) NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO equivalent_settings
  (id, base_price_3_6kw, residential_coefficient, commercial_coefficient)
VALUES (1, 3600.00, 1.000, 1.200)
ON DUPLICATE KEY UPDATE id = id;

ALTER TABLE sales_orders
  ADD COLUMN include_minor_items TINYINT(1) NOT NULL DEFAULT 0 AFTER remark;
