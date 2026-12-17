-- 供应商供货价变更审批：供应商提交申请，管理员审批后才更新成本价（供货价）。
-- 审批只影响 products.cost_price，绝不修改 sale_price 或任何门店售价。
CREATE TABLE IF NOT EXISTS supplier_price_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id BIGINT UNSIGNED NOT NULL,
  supplier_id BIGINT UNSIGNED NOT NULL,
  old_cost_price DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  requested_cost_price DECIMAL(12,2) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  requested_by BIGINT UNSIGNED NULL,
  requested_by_name VARCHAR(80) NULL,
  requested_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_by_name VARCHAR(80) NULL,
  reviewed_at DATETIME NULL,
  review_note VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_spr_product_status (product_id, status),
  KEY idx_spr_supplier_status (supplier_id, status),
  KEY idx_spr_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
