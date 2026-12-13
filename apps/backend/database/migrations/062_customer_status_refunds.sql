-- 客户状态机 + 客户退款流程
ALTER TABLE customers
  ADD COLUMN status VARCHAR(30) NOT NULL DEFAULT 'active' AFTER customer_level_name,
  ADD KEY idx_customers_status (status);

CREATE TABLE IF NOT EXISTS customer_refunds (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  refund_no VARCHAR(40) NOT NULL,
  customer_id BIGINT UNSIGNED NOT NULL,
  order_id BIGINT UNSIGNED NULL,
  prospect_id BIGINT UNSIGNED NULL,
  store_id BIGINT UNSIGNED NOT NULL,
  sales_user_id BIGINT UNSIGNED NULL,
  sales_user_name VARCHAR(80) NULL,
  refund_type ENUM('full','partial') NOT NULL DEFAULT 'partial',
  previous_customer_status VARCHAR(30) NULL,
  amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  status VARCHAR(30) NOT NULL DEFAULT 'pending_manager',
  reason VARCHAR(500) NULL,
  requested_by BIGINT UNSIGNED NULL,
  requested_by_name VARCHAR(80) NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_by_name VARCHAR(80) NULL,
  reviewed_at DATETIME NULL,
  completed_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_customer_refunds_no (refund_no),
  KEY idx_customer_refunds_customer (customer_id),
  KEY idx_customer_refunds_order (order_id),
  KEY idx_customer_refunds_status (store_id, status),
  KEY idx_customer_refunds_completed (completed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
