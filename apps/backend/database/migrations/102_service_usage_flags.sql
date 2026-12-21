-- 服务用途开关：可零售服务（门店销售可选）与套餐服务（套餐定制可选）
ALTER TABLE products
  ADD COLUMN service_retail_enabled TINYINT(1) NOT NULL DEFAULT 0 AFTER service_ratio_battery,
  ADD COLUMN service_package_enabled TINYINT(1) NOT NULL DEFAULT 0 AFTER service_retail_enabled;

-- 既有服务项此前已用于套餐定制，默认保留套餐服务能力；可零售服务由管理员按需勾选
UPDATE products
SET service_package_enabled = 1
WHERE product_type = 'service';
