-- 服务项增强 + 服务包 + 项目自定义套餐
-- 1) 服务项支持服务简介（500 字以内）与固定价/比例定价
-- 2) 服务包（product_type = service_package）由系统管理员维护，通过 product_bom_items(bom_type='service_package') 关联服务项
-- 3) 项目订单中订制的套餐仅保存在项目下（project_packages），不写入产品主数据

ALTER TABLE products
  ADD COLUMN service_description VARCHAR(500) NULL AFTER spec,
  ADD COLUMN service_pricing_mode VARCHAR(20) NOT NULL DEFAULT 'fixed' AFTER service_description,
  ADD COLUMN service_ratio_module DECIMAL(5,2) NOT NULL DEFAULT 0 AFTER service_pricing_mode,
  ADD COLUMN service_ratio_inverter DECIMAL(5,2) NOT NULL DEFAULT 0 AFTER service_ratio_module,
  ADD COLUMN service_ratio_battery DECIMAL(5,2) NOT NULL DEFAULT 0 AFTER service_ratio_inverter;

CREATE TABLE IF NOT EXISTS project_packages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  package_no VARCHAR(40) NULL,
  name VARCHAR(160) NOT NULL,
  name_en VARCHAR(160) NULL,
  name_km VARCHAR(160) NULL,
  spec VARCHAR(255) NULL,
  items JSON NOT NULL,
  total_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  cost_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_project_packages_project (project_id),
  KEY idx_project_packages_no (package_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
