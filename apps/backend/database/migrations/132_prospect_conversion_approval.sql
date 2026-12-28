-- 132: 销售（store_clerk）线索转商机审批
-- 规则：销售人员可以发起「转化商机」并填写转化问卷，但申请先落 prospect_conversion_requests(pending)，
--       经所属门店店长或系统管理员审批通过后，才按原问卷内容正式创建 prospects；
--       店长/管理员本人转化仍直接生效，不走此申请。
-- 与 prospect_loss_requests / project_create_requests 同一审批范式，统一在审批中心处理。

CREATE TABLE IF NOT EXISTS prospect_conversion_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  request_no VARCHAR(40) NOT NULL COMMENT '转化申请单号 PCV-YYYYMMDD-####',
  store_id BIGINT UNSIGNED NOT NULL,
  lead_id BIGINT UNSIGNED NOT NULL,
  lead_no VARCHAR(40) NULL,
  customer_id BIGINT UNSIGNED NULL,
  customer_name VARCHAR(120) NULL,
  quiz_total INT NULL COMMENT '转化问卷总分 0-100，便于审批列表展示',
  expected_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  payload_json MEDIUMTEXT NOT NULL COMMENT '转化提交原文（问卷五题/预计金额/预计成交日期/邮箱），审批通过时重放',
  status VARCHAR(20) NOT NULL DEFAULT 'pending' COMMENT 'pending/approved/rejected',
  requested_by BIGINT UNSIGNED NULL,
  requested_by_name VARCHAR(80) NULL,
  requested_by_role VARCHAR(20) NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_by_name VARCHAR(80) NULL,
  reviewed_at TIMESTAMP NULL,
  review_remark VARCHAR(255) NULL,
  created_prospect_id BIGINT UNSIGNED NULL,
  created_prospect_no VARCHAR(40) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_pcr_request_no (request_no),
  KEY idx_pcr_lead (lead_id),
  KEY idx_pcr_store_status (store_id, status),
  KEY idx_pcr_requested_by (requested_by)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 审批中心流程开关（默认启用，审批人=店长；管理员在审批中心同样可审）
INSERT INTO approval_flows (flow_code, name, biz_type, approver_role, enabled, description)
VALUES ('PROSPECT_CONVERSION', '线索转化商机审批', 'prospect_conversion', 'store_manager', 1,
        '销售人员提交线索转化商机申请（含转化问卷），须经店长或系统管理员审批通过后才正式生成商机')
ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description);
