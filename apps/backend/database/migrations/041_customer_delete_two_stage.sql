-- 客户删除申请改为两级审批：店长先审批，系统管理员终审
-- 状态：pending_manager → pending_admin → approved / rejected

-- 1. 历史待审批数据归入店长审批阶段（此时旧 ENUM 仍允许 pending）
UPDATE customer_delete_requests SET status = 'pending_manager' WHERE status = 'pending';

-- 2. 调整状态枚举
ALTER TABLE customer_delete_requests
  MODIFY status ENUM('pending_manager','pending_admin','approved','rejected')
  NOT NULL DEFAULT 'pending_manager';

-- 3. 记录店长审批信息
ALTER TABLE customer_delete_requests
  ADD COLUMN manager_reviewed_by BIGINT UNSIGNED NULL AFTER reviewed_by,
  ADD COLUMN manager_reviewed_by_name VARCHAR(80) NULL AFTER manager_reviewed_by,
  ADD COLUMN manager_reviewed_at DATETIME NULL AFTER manager_reviewed_by_name,
  ADD COLUMN manager_review_remark VARCHAR(500) NULL AFTER manager_reviewed_at;
