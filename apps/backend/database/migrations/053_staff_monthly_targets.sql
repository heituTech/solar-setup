-- 店员月度销售目标：店长/管理员为门店店员分配个人目标
CREATE TABLE IF NOT EXISTS staff_monthly_targets (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  store_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  target_month CHAR(7) NOT NULL,
  converted_deal_target DECIMAL(12,2) NOT NULL DEFAULT 0,
  new_customer_target DECIMAL(12,2) NOT NULL DEFAULT 0,
  valid_lead_target INT NOT NULL DEFAULT 0,
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  updated_by BIGINT UNSIGNED NULL,
  updated_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_staff_month (store_id, user_id, target_month),
  KEY idx_staff_target_month (target_month)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
