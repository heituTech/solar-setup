-- Prospect（商机）独立表：Lead 合格后进入，成交后转 Customer
CREATE TABLE IF NOT EXISTS prospects (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  prospect_no VARCHAR(40) NOT NULL,
  lead_id BIGINT UNSIGNED NULL,
  customer_id BIGINT UNSIGNED NULL,
  store_id BIGINT UNSIGNED NULL,
  name VARCHAR(120) NOT NULL,
  phone VARCHAR(40) NULL,
  email VARCHAR(120) NULL,
  source VARCHAR(40) NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'in_progress',
  owner_user_id BIGINT UNSIGNED NULL,
  owner_user_name VARCHAR(80) NULL,
  expected_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  quoted_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  won_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  lost_reason VARCHAR(255) NULL,
  on_hold_reason VARCHAR(255) NULL,
  qualified_at DATETIME NULL,
  won_at DATETIME NULL,
  lost_at DATETIME NULL,
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_prospects_no (prospect_no),
  UNIQUE KEY uk_prospects_lead (lead_id),
  KEY idx_prospects_store_status (store_id, status),
  KEY idx_prospects_owner (owner_user_id),
  KEY idx_prospects_customer (customer_id),
  KEY idx_prospects_won_at (won_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 存量已转客户线索回填为已成交商机，时间沿用原转换时间，避免历史业绩被算到当月
INSERT INTO prospects
  (prospect_no, lead_id, customer_id, store_id, name, phone, source, status,
   owner_user_id, owner_user_name, qualified_at, won_at,
   created_by, created_by_name, created_at)
SELECT CONCAT('PR', LPAD(l.id, 6, '0')), l.id, l.customer_id, l.store_id,
  l.contact_name, l.phone, l.source, 'won',
  COALESCE(l.owner_user_id, l.created_by), COALESCE(l.owner_user_name, l.created_by_name),
  COALESCE(l.converted_at, l.updated_at, l.created_at), COALESCE(l.converted_at, l.updated_at, l.created_at),
  l.created_by, l.created_by_name, COALESCE(l.converted_at, l.created_at)
FROM leads l
WHERE l.status = 'qualified'
  AND l.customer_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM prospects p WHERE p.lead_id = l.id);
