-- 结构工程报价：勘测员/结构工程师在勘测阶段录入人天与配套材料，店长审批后并入方案报价
CREATE TABLE IF NOT EXISTS structural_quotes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  status ENUM('draft','pending','approved','rejected') NOT NULL DEFAULT 'draft',
  version INT NOT NULL DEFAULT 1,
  total_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  remark VARCHAR(500) NULL,
  merged_quote_id BIGINT UNSIGNED NULL,
  submitted_by BIGINT UNSIGNED NULL,
  submitted_by_name VARCHAR(80) NULL,
  submitted_at DATETIME NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_by_name VARCHAR(80) NULL,
  reviewed_at DATETIME NULL,
  review_remark VARCHAR(500) NULL,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_structural_quote_project (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS structural_quote_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  structural_quote_id BIGINT UNSIGNED NOT NULL,
  item_type ENUM('labor','purchased_material','inventory_material') NOT NULL,
  name VARCHAR(160) NOT NULL,
  spec VARCHAR(255) NULL,
  unit VARCHAR(40) NULL,
  qty DECIMAL(12,3) NOT NULL DEFAULT 0,
  unit_price DECIMAL(14,2) NOT NULL DEFAULT 0,
  amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  product_id BIGINT UNSIGNED NULL,
  remark VARCHAR(255) NULL,
  sort INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_structural_quote_items (structural_quote_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO approval_flows (flow_code, name, biz_type, approver_role, enabled, description) VALUES
  ('STRUCTURAL_QUOTE', '结构工程报价审批', 'structural_quote', 'store_manager', 1, '勘测员/结构工程师提交结构工程报价，店长审批通过后自动并入方案报价');
