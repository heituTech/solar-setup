-- 客户档案硬删除申请：店员只能申请删除本人创建的客户，店长/管理员审批
CREATE TABLE IF NOT EXISTS customer_delete_requests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  customer_id BIGINT UNSIGNED NOT NULL,
  customer_code VARCHAR(40) NULL,
  customer_name VARCHAR(120) NOT NULL,
  store_id BIGINT UNSIGNED NULL,
  reason VARCHAR(500) NULL,
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  requested_by BIGINT UNSIGNED NOT NULL,
  requested_by_name VARCHAR(80) NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_by_name VARCHAR(80) NULL,
  reviewed_at DATETIME NULL,
  review_remark VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_customer (customer_id),
  KEY idx_status_store (status, store_id),
  KEY idx_requested_by (requested_by)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
