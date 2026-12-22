-- 促销管理模块
-- 1) 产品/服务主数据新增最低限价（促销后金额不得低于限价；不改动成本价、原价、服务基准价）
-- 2) 促销活动主表、促销日志表（订单结算应用 / 退款及作废回滚额度）
-- 3) 销售单明细新增促销折扣、促销名称与赠品行标记

ALTER TABLE products
  ADD COLUMN min_sale_price DECIMAL(14,2) NULL AFTER sale_price,
  ADD COLUMN min_service_price DECIMAL(14,2) NULL AFTER min_sale_price;

ALTER TABLE sales_order_items
  ADD COLUMN original_amount DECIMAL(14,2) NOT NULL DEFAULT 0 AFTER amount,
  ADD COLUMN discount_amount DECIMAL(14,2) NOT NULL DEFAULT 0 AFTER original_amount,
  ADD COLUMN promotion_names VARCHAR(255) NULL AFTER discount_amount,
  ADD COLUMN is_gift TINYINT(1) NOT NULL DEFAULT 0 AFTER promotion_names;

UPDATE sales_order_items SET original_amount = amount WHERE original_amount = 0;

CREATE TABLE IF NOT EXISTS promotions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(160) NOT NULL,
  description VARCHAR(500) NULL,
  promotion_type VARCHAR(30) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  scope_types JSON NULL,
  target_product_ids JSON NULL,
  blacklist_product_ids JSON NULL,
  rule_json JSON NULL,
  store_ids JSON NULL,
  customer_tags JSON NULL,
  start_at DATETIME NULL,
  end_at DATETIME NULL,
  priority INT NOT NULL DEFAULT 100,
  stackable TINYINT(1) NOT NULL DEFAULT 0,
  max_discount_amount DECIMAL(14,2) NULL,
  used_discount_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  used_order_count INT NOT NULL DEFAULT 0,
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_promotions_code (code),
  KEY idx_promotions_status (status),
  KEY idx_promotions_type (promotion_type),
  KEY idx_promotions_window (start_at, end_at),
  KEY idx_promotions_priority (priority)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS promotion_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  promotion_id BIGINT UNSIGNED NOT NULL,
  promotion_code VARCHAR(40) NULL,
  promotion_name VARCHAR(160) NULL,
  promotion_type VARCHAR(30) NULL,
  action VARCHAR(20) NOT NULL DEFAULT 'apply',
  order_id BIGINT UNSIGNED NULL,
  order_no VARCHAR(40) NULL,
  project_id BIGINT UNSIGNED NULL,
  store_id BIGINT UNSIGNED NULL,
  customer_id BIGINT UNSIGNED NULL,
  base_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  discount_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  rollback_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  gift_qty DECIMAL(14,3) NOT NULL DEFAULT 0,
  detail_json JSON NULL,
  original_log_id BIGINT UNSIGNED NULL,
  refund_id BIGINT UNSIGNED NULL,
  remark VARCHAR(255) NULL,
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_promotion_logs_promotion (promotion_id),
  KEY idx_promotion_logs_order (order_id),
  KEY idx_promotion_logs_created (created_at),
  KEY idx_promotion_logs_action (action)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
