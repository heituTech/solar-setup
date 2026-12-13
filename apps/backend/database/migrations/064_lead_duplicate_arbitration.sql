-- 重复机会仲裁：同一客户已有在途商机时，新线索不硬性拦截，
-- 由店长判定是否属于同一业务机会；判定重复即关闭新线索，判定独立才可继续推进。
CREATE TABLE IF NOT EXISTS lead_duplicate_arbitrations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  store_id BIGINT UNSIGNED NOT NULL,
  customer_id BIGINT UNSIGNED NULL,
  customer_code VARCHAR(40) NULL,
  customer_name VARCHAR(120) NULL,
  lead_id BIGINT UNSIGNED NOT NULL,
  lead_no VARCHAR(40) NULL,
  prospect_id BIGINT UNSIGNED NULL,
  prospect_no VARCHAR(40) NULL,
  new_owner_user_id BIGINT UNSIGNED NULL,
  new_owner_user_name VARCHAR(80) NULL,
  original_owner_user_id BIGINT UNSIGNED NULL,
  original_owner_user_name VARCHAR(80) NULL,
  status ENUM('pending','closed_duplicate','independent') NOT NULL DEFAULT 'pending',
  reason VARCHAR(500) NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_by_name VARCHAR(80) NULL,
  reviewed_at DATETIME NULL,
  review_remark VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_lead_arbitration_lead (lead_id),
  KEY idx_lead_arbitration_store_status (store_id, status),
  KEY idx_lead_arbitration_customer (customer_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
