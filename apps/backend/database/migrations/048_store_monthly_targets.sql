-- 门店月度销售目标 + 客户折算配置 + 业务状态字典

CREATE TABLE IF NOT EXISTS store_monthly_targets (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  store_id BIGINT UNSIGNED NOT NULL,
  target_month CHAR(7) NOT NULL,
  season_type ENUM('peak','off') NOT NULL DEFAULT 'peak',
  season_coefficient DECIMAL(4,2) NOT NULL DEFAULT 1.00,
  target_tier VARCHAR(40) NOT NULL DEFAULT 'standard',
  converted_deal_target DECIMAL(12,2) NOT NULL DEFAULT 0,
  new_customer_target DECIMAL(12,2) NOT NULL DEFAULT 0,
  valid_lead_target INT NOT NULL DEFAULT 0,
  baseline_conversion_rate DECIMAL(5,2) NOT NULL DEFAULT 0,
  adjust_remark VARCHAR(255) NULL,
  status ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  updated_by BIGINT UNSIGNED NULL,
  updated_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_store_month (store_id, target_month),
  KEY idx_target_month (target_month)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS customer_conversion_rules (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  level_id BIGINT UNSIGNED NOT NULL,
  level_name VARCHAR(80) NULL,
  customer_type ENUM('residential','commercial') NOT NULL,
  intent_weight DECIMAL(6,2) NOT NULL DEFAULT 1.00,
  deal_weight DECIMAL(6,2) NOT NULL DEFAULT 1.00,
  status ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_level_type (level_id, customer_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS business_status_rules (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  domain ENUM('lead','customer','order') NOT NULL,
  status VARCHAR(40) NOT NULL,
  category ENUM('valid_lead','new_customer','deal','exclude') NOT NULL,
  name VARCHAR(80) NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  remark VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_domain_status (domain, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- A 级工商业：意向新增权重 3、成交权重 3；其余默认 1
INSERT INTO customer_conversion_rules
  (level_id, level_name, customer_type, intent_weight, deal_weight)
SELECT l.id, l.name, t.customer_type,
  CASE WHEN l.code = 'LV0001' AND t.customer_type = 'commercial' THEN 3 ELSE 1 END,
  CASE WHEN l.code = 'LV0001' AND t.customer_type = 'commercial' THEN 3 ELSE 1 END
FROM customer_levels l
CROSS JOIN (SELECT 'residential' AS customer_type UNION ALL SELECT 'commercial') t
WHERE 1 = 1
ON DUPLICATE KEY UPDATE level_name = VALUES(level_name);

INSERT INTO business_status_rules (domain, status, category, name) VALUES
  ('lead', 'new', 'valid_lead', '待跟进'),
  ('lead', 'following', 'valid_lead', '跟进中'),
  ('lead', 'converted', 'valid_lead', '已转客户'),
  ('lead', 'lost', 'exclude', '已流失'),
  ('customer', 'created', 'new_customer', '新增客户'),
  ('order', 'draft', 'exclude', '草稿'),
  ('order', 'confirmed', 'deal', '已确认'),
  ('order', 'cancelled', 'exclude', '已作废')
ON DUPLICATE KEY UPDATE category = VALUES(category), name = VALUES(name);
