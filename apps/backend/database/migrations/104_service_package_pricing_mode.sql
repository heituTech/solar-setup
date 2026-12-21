-- 服务组合定价方式：auto 按明细服务项价格累加（默认），manual 手动固定售价
ALTER TABLE products
  ADD COLUMN service_package_pricing_mode VARCHAR(20) NOT NULL DEFAULT 'auto' AFTER service_ratio_battery;
