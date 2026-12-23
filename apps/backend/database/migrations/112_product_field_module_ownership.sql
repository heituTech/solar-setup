-- 产品模块字段归属：
-- 1) 在售状态（商品上下架状态）归属【产品管理】模块，统一在 products 表维护；
-- 2) 采购业务属性（是否可采购、是否需要补货、供应商是否还供货）归属【采购管理】模块，
--    独立存储于 procurement_product_attributes，避免与产品主数据字段交叉维护。

ALTER TABLE products
  ADD COLUMN sale_status VARCHAR(20) NOT NULL DEFAULT 'on_sale'
    COMMENT '在售状态（产品管理维护）：on_sale=上架/在售，off_sale=下架'
    AFTER status,
  ADD KEY idx_products_sale_status (sale_status);

UPDATE products SET sale_status = 'on_sale' WHERE status = 'active';
UPDATE products SET sale_status = 'off_sale' WHERE status <> 'active';

CREATE TABLE IF NOT EXISTS procurement_product_attributes (
  product_id BIGINT UNSIGNED NOT NULL,
  can_purchase TINYINT(1) NOT NULL DEFAULT 1 COMMENT '是否可采购：1=是，0=否',
  need_replenishment TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否需要补货：1=是，0=否',
  supplier_supplying TINYINT(1) NOT NULL DEFAULT 1 COMMENT '供应商是否还供货：1=是，0=否',
  updated_by BIGINT UNSIGNED NULL,
  updated_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (product_id),
  KEY idx_ppa_flags (can_purchase, need_replenishment, supplier_supplying),
  CONSTRAINT fk_ppa_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='采购管理：采购业务属性（模块专属维护）';
