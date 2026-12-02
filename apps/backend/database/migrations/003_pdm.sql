-- PDM：产品数据管理扩展 + 套餐（销售 BOM）
-- 1) products 增加产品类型、结构化规格、多语言名称
-- 2) 新增 product_bom_items：套餐/成品与组件的关系
-- 3) 销售明细增加套餐快照，保证历史单据不受 BOM 后续变更影响

ALTER TABLE products
  ADD COLUMN product_type VARCHAR(20) NOT NULL DEFAULT 'material' AFTER category,
  ADD COLUMN spec_json JSON NULL AFTER spec,
  ADD COLUMN name_en VARCHAR(160) NULL AFTER name,
  ADD COLUMN name_km VARCHAR(160) NULL AFTER name_en;

CREATE TABLE IF NOT EXISTS product_bom_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  parent_product_id BIGINT UNSIGNED NOT NULL,
  component_product_id BIGINT UNSIGNED NOT NULL,
  qty DECIMAL(14,3) NOT NULL DEFAULT 1,
  unit VARCHAR(20) NULL,
  bom_type VARCHAR(20) NOT NULL DEFAULT 'sales',
  sort_order INT NOT NULL DEFAULT 0,
  remark VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_bom_parent_component (parent_product_id, component_product_id, bom_type),
  KEY idx_bom_component (component_product_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

ALTER TABLE sales_order_items
  ADD COLUMN item_type VARCHAR(20) NOT NULL DEFAULT 'material' AFTER product_id,
  ADD COLUMN package_components JSON NULL AFTER amount;
