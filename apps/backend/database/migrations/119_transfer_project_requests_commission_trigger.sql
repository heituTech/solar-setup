-- 119: 线索/商机移交审批 + 无商机项目工单审批 + 提成触发口径增强
-- 对应业务规则（2026-12）：
--   1) 线索/商机支持单对象移交；店长将销售名下对象移交至自身时，必须经系统管理员审批；
--   2) 未绑定商机的项目工单创建需店长审批，通过后才生成 projects 工单（防抢单）；
--   3) 商机记录「线索转商机操作人」，作为线索侧提成的唯一归属主体（新单新生效，历史不追溯）；
--   4) commission_records 记录触发节点（成交+全款）、实际回款基数与资格判定快照，便于审计。

-- ---------------------------------------------------------------------------
-- 1. 线索/商机移交申请单（仅「店长移交给自己」等需 admin 审批的场景落单）
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ownership_transfer_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  object_type ENUM('lead','prospect') NOT NULL COMMENT '移交对象类型',
  object_id BIGINT UNSIGNED NOT NULL,
  object_no VARCHAR(40) NULL COMMENT '线索编号/商机编号快照',
  store_id BIGINT UNSIGNED NOT NULL,
  from_user_id BIGINT UNSIGNED NULL COMMENT '移交前归属人',
  from_user_name VARCHAR(80) NULL,
  to_user_id BIGINT UNSIGNED NOT NULL COMMENT '目标归属人（自移交时=申请店长）',
  to_user_name VARCHAR(80) NULL,
  requested_by BIGINT UNSIGNED NOT NULL COMMENT '操作发起人',
  requested_by_name VARCHAR(80) NULL,
  reason VARCHAR(500) NULL,
  status ENUM('pending_admin','approved','rejected') NOT NULL DEFAULT 'pending_admin',
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_by_name VARCHAR(80) NULL,
  reviewed_at DATETIME NULL,
  review_remark VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_otr_object (object_type, object_id, status),
  KEY idx_otr_store (store_id, status),
  KEY idx_otr_requester (requested_by, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- 2. 未绑定商机的项目工单创建申请（店长审批通过后才创建 projects 记录）
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS project_create_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_no VARCHAR(40) NOT NULL,
  store_id BIGINT UNSIGNED NOT NULL,
  customer_name VARCHAR(120) NOT NULL,
  customer_phone VARCHAR(40) NULL,
  customer_address VARCHAR(255) NULL,
  capacity_kw DECIMAL(12,2) NOT NULL DEFAULT 0,
  system_type VARCHAR(30) NOT NULL DEFAULT 'roof',
  has_grid_connection TINYINT(1) NULL COMMENT 'NULL=未填写, 0=无, 1=有',
  requirements VARCHAR(1000) NULL,
  remark VARCHAR(500) NULL,
  payload_json JSON NULL COMMENT '提交时完整入参快照',
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  requested_by BIGINT UNSIGNED NOT NULL,
  requested_by_name VARCHAR(80) NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_by_name VARCHAR(80) NULL,
  reviewed_at DATETIME NULL,
  review_remark VARCHAR(255) NULL,
  created_project_id BIGINT UNSIGNED NULL COMMENT '审批通过后生成的项目工单 id',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_pcr_request_no (request_no),
  KEY idx_pcr_store (store_id, status),
  KEY idx_pcr_requester (requested_by, status),
  KEY idx_pcr_project (created_project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- 3. 商机补充「线索转商机操作人」（qualify / 直接转客户成交两条入口写入）
-- ---------------------------------------------------------------------------
ALTER TABLE prospects
  ADD COLUMN converter_user_id BIGINT UNSIGNED NULL AFTER owner_user_name,
  ADD COLUMN converter_user_name VARCHAR(80) NULL AFTER converter_user_id,
  ADD COLUMN converted_at DATETIME NULL AFTER converter_user_name,
  ADD KEY idx_prospects_converter (converter_user_id);

-- ---------------------------------------------------------------------------
-- 4. 提成记录补充触发与判定审计字段
-- ---------------------------------------------------------------------------
ALTER TABLE commission_records
  ADD COLUMN trigger_stage VARCHAR(30) NULL COMMENT '触发节点：order_confirm=订单确认成交, receipt_paid=尾款确认全款结清',
  ADD COLUMN paid_basis DECIMAL(14,2) NULL COMMENT '触发时该订单累计已确认实际回款金额',
  ADD COLUMN qualification_json JSON NULL COMMENT '资格判定快照：主体/豁免/原因/纯计算输入输出',
  ADD COLUMN settled_at DATETIME NULL COMMENT '核算落账时间（成交且全款到账时点）';

-- ---------------------------------------------------------------------------
-- 5. 审批流种子：移交 admin 终审；无商机工单店长审批
-- ---------------------------------------------------------------------------
INSERT IGNORE INTO approval_flows (flow_code, name, biz_type, approver_role, enabled, description) VALUES
  ('OWNERSHIP_TRANSFER', '线索/商机移交审批', 'ownership_transfer', 'admin', 1, '店长将销售名下线索/商机移交至自身时，必须由系统管理员审批；通过后归属才变更，驳回保留原归属'),
  ('PROJECT_CREATE', '无商机项目工单审批', 'project_create', 'store_manager', 1, '未绑定商机的项目工单创建需所属门店店长审批，通过后正式生成项目工单，防止恶意抢单');
