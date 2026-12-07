-- 客户分级 + 线索管理
-- 分级：全局字典，销售店员可增删改查；客户档案通过 customer_level_id 引用
-- 线索：门店/负责人数据权限，支持跟进记录与转客户

CREATE TABLE IF NOT EXISTS customer_levels (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(80) NOT NULL,
  description VARCHAR(500) NULL,
  sort INT NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_customer_levels_code (code),
  UNIQUE KEY uk_customer_levels_name (name),
  KEY idx_customer_levels_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 默认分级：避免首次进入时下拉为空
INSERT IGNORE INTO customer_levels (code, name, description, sort) VALUES
  ('LV0001', '重点客户', '需求明确、成交概率高，优先跟进', 10),
  ('LV0002', '普通客户', '常规零售客户', 20),
  ('LV0003', '潜在客户', '初次接触，尚在培育期', 30);

-- 校准分级编码序列，避免 nextCode 从 LV0001 重新开始触发唯一键冲突
INSERT INTO sys_sequences (name, period, seq_value)
SELECT 'customer_level', 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0)
FROM customer_levels
ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value));

-- 客户档案关联分级（名称冗余存储，便于列表/详情直接展示）
ALTER TABLE customers
  ADD COLUMN customer_level_id BIGINT UNSIGNED NULL AFTER source,
  ADD COLUMN customer_level_name VARCHAR(80) NULL AFTER customer_level_id,
  ADD KEY idx_customers_level (customer_level_id);

-- 线索：联系人 / 电话 / 意向描述 / 状态 / 负责人
CREATE TABLE IF NOT EXISTS leads (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  lead_no VARCHAR(40) NOT NULL,
  store_id BIGINT UNSIGNED NULL,
  contact_name VARCHAR(120) NOT NULL,
  phone VARCHAR(40) NULL,
  intent VARCHAR(1000) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'new',
  owner_user_id BIGINT UNSIGNED NULL,
  owner_user_name VARCHAR(80) NULL,
  customer_id BIGINT UNSIGNED NULL,
  converted_at DATETIME NULL,
  remark VARCHAR(500) NULL,
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_leads_no (lead_no),
  KEY idx_leads_store (store_id),
  KEY idx_leads_status (status),
  KEY idx_leads_owner (owner_user_id),
  KEY idx_leads_customer (customer_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 线索跟进记录
CREATE TABLE IF NOT EXISTS lead_followups (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  lead_id BIGINT UNSIGNED NOT NULL,
  content VARCHAR(1000) NOT NULL,
  status VARCHAR(20) NULL,
  next_follow_at DATE NULL,
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_lead_followups_lead (lead_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
