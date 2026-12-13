-- 线索双角色（线索提供人 + 跟进负责人）、移交日志与成交提成/当量分配

-- 1. 线索提供人：默认创建人，后续只能通过移交接口变更
ALTER TABLE leads
  ADD COLUMN provider_user_id BIGINT UNSIGNED NULL AFTER owner_user_name,
  ADD COLUMN provider_user_name VARCHAR(80) NULL AFTER provider_user_id,
  ADD KEY idx_leads_provider (provider_user_id);

UPDATE leads SET provider_user_id = created_by, provider_user_name = created_by_name
WHERE provider_user_id IS NULL;

-- 2. 移交日志：提供人/跟进人变更必须留痕
CREATE TABLE IF NOT EXISTS lead_transfers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  lead_id BIGINT UNSIGNED NOT NULL,
  store_id BIGINT UNSIGNED NULL,
  from_provider_id BIGINT UNSIGNED NULL,
  from_provider_name VARCHAR(80) NULL,
  to_provider_id BIGINT UNSIGNED NULL,
  to_provider_name VARCHAR(80) NULL,
  from_owner_id BIGINT UNSIGNED NULL,
  from_owner_name VARCHAR(80) NULL,
  to_owner_id BIGINT UNSIGNED NULL,
  to_owner_name VARCHAR(80) NULL,
  reason VARCHAR(500) NULL,
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_lead_transfers_lead (lead_id),
  KEY idx_lead_transfers_store (store_id)
);

-- 3. 提成规则：每门店每月一条；缺省时用系统默认，历史月份只读
CREATE TABLE IF NOT EXISTS commission_rules (
  store_id BIGINT UNSIGNED NOT NULL,
  rule_month CHAR(7) NOT NULL,
  mode VARCHAR(20) NOT NULL DEFAULT 'split',
  commission_rate DECIMAL(5,2) NOT NULL DEFAULT 10,
  provider_share_pct DECIMAL(5,2) NOT NULL DEFAULT 30,
  fixed_reward DECIMAL(12,2) NOT NULL DEFAULT 0,
  updated_by BIGINT UNSIGNED NULL,
  updated_by_name VARCHAR(80) NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (store_id, rule_month)
);

-- 4. 成交提成/当量记录：一个订单一条，退单冲正
CREATE TABLE IF NOT EXISTS commission_records (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT UNSIGNED NOT NULL,
  order_no VARCHAR(40) NULL,
  store_id BIGINT UNSIGNED NULL,
  lead_id BIGINT UNSIGNED NULL,
  customer_id BIGINT UNSIGNED NULL,
  rule_month CHAR(7) NOT NULL,
  amount_basis DECIMAL(14,2) NOT NULL DEFAULT 0,
  commission_total DECIMAL(14,2) NOT NULL DEFAULT 0,
  mode VARCHAR(20) NOT NULL DEFAULT 'split',
  provider_user_id BIGINT UNSIGNED NULL,
  provider_user_name VARCHAR(80) NULL,
  provider_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  provider_credit DECIMAL(8,3) NOT NULL DEFAULT 0,
  owner_user_id BIGINT UNSIGNED NULL,
  owner_user_name VARCHAR(80) NULL,
  owner_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  owner_credit DECIMAL(8,3) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reversed_at TIMESTAMP NULL,
  UNIQUE KEY uk_commission_order (order_id),
  KEY idx_commission_store (store_id, status),
  KEY idx_commission_provider (provider_user_id, status),
  KEY idx_commission_owner (owner_user_id, status)
);

-- 5. 店长仲裁调整：保留调整前后快照
CREATE TABLE IF NOT EXISTS commission_adjustments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  commission_id BIGINT UNSIGNED NOT NULL,
  store_id BIGINT UNSIGNED NULL,
  before_json JSON NULL,
  after_json JSON NULL,
  reason VARCHAR(500) NULL,
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_commission_adjust_commission (commission_id),
  KEY idx_commission_adjust_store (store_id)
);
