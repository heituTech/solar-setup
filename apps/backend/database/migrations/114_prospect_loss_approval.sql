-- 114: 商机流失审批
-- 规则：销售人员(store_clerk)提交商机流失必须经店长审批后才生效；店长/管理员可直接执行。
-- 线索流失不走此流程，仍可直接标记 lost_lead。

CREATE TABLE IF NOT EXISTS prospect_loss_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  prospect_id BIGINT UNSIGNED NOT NULL,
  store_id BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(255) NULL,
  requested_by BIGINT UNSIGNED NULL,
  requested_by_name VARCHAR(80) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' COMMENT 'pending/approved/rejected',
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_by_name VARCHAR(80) NULL,
  reviewed_at TIMESTAMP NULL,
  review_remark VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_plr_prospect (prospect_id),
  KEY idx_plr_store_status (store_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 审批中心流程开关（默认启用，审批人=店长；管理员在审批中心同样可审）
INSERT INTO approval_flows (flow_code, name, biz_type, approver_role, enabled, description)
VALUES ('prospect_loss', '商机流失审批', 'prospect_loss', 'store_manager', 1,
        '销售人员提交商机流失申请，须经店长审批通过后商机状态才变更为已流失')
ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description);
