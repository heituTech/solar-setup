-- 店员主动认领线索需店长审批：认领申请单 + 审批流配置
CREATE TABLE IF NOT EXISTS lead_claim_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  lead_id BIGINT UNSIGNED NOT NULL,
  lead_no VARCHAR(40) NULL,
  store_id BIGINT UNSIGNED NOT NULL,
  contact_name VARCHAR(120) NULL,
  phone VARCHAR(40) NULL,
  requested_by BIGINT UNSIGNED NOT NULL,
  requested_by_name VARCHAR(80) NULL,
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_by_name VARCHAR(80) NULL,
  reviewed_at DATETIME NULL,
  review_remark VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_lead_claim_lead (lead_id, status),
  KEY idx_lead_claim_store (store_id, status),
  KEY idx_lead_claim_requester (requested_by, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO approval_flows (flow_code, name, biz_type, approver_role, enabled, description) VALUES
  ('LEAD_CLAIM', '线索认领审批', 'lead_claim', 'store_manager', 1, '店员主动认领公共池线索后由店长审批，通过后完成归属');
