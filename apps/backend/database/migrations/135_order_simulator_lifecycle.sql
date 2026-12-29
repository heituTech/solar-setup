-- 135: 订单模拟器权限治理后的记录生命周期、软删除恢复与操作日志。
--      规则：创建后 7 个自然日有效；第 5 天提醒延期；第 7 天未延期进入待删除；
--      用户/系统软删除均保留 7 天管理员恢复窗口；不物理删除模拟主从数据。

ALTER TABLE order_simulations
  ADD COLUMN remind_at DATETIME NULL COMMENT '第5天延期提醒扫描时间' AFTER simulated_at,
  ADD COLUMN expires_at DATETIME NULL COMMENT '当前有效期截止时间（延期后顺延）' AFTER remind_at,
  ADD COLUMN reminder_sent_at DATETIME NULL COMMENT '最近一次延期提醒发送时间' AFTER expires_at,
  ADD COLUMN reminder_notification_id BIGINT UNSIGNED NULL COMMENT '最近一次延期提醒通知ID' AFTER reminder_sent_at,
  ADD COLUMN extension_count INT NOT NULL DEFAULT 0 COMMENT '累计延期次数' AFTER reminder_notification_id,
  ADD COLUMN last_extended_at DATETIME NULL COMMENT '最近一次延期时间' AFTER extension_count,
  ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'active' COMMENT 'active/pending_deletion/deleted' AFTER last_extended_at,
  ADD COLUMN delete_source VARCHAR(20) NULL COMMENT '删除来源：user/scheduler' AFTER status,
  ADD COLUMN deleted_at DATETIME NULL COMMENT '软删除/进入待删除时间' AFTER delete_source,
  ADD COLUMN deleted_by BIGINT UNSIGNED NULL COMMENT '用户删除操作人' AFTER deleted_at,
  ADD COLUMN deleted_by_name VARCHAR(80) NULL COMMENT '用户删除操作人姓名' AFTER deleted_by,
  ADD COLUMN delete_reason VARCHAR(255) NULL COMMENT '删除/待删除原因' AFTER deleted_by_name,
  ADD COLUMN restore_deadline DATETIME NULL COMMENT '管理员恢复截止时间（删除后7天）' AFTER delete_reason,
  ADD COLUMN restored_at DATETIME NULL COMMENT '最近一次恢复时间' AFTER restore_deadline,
  ADD COLUMN restored_by BIGINT UNSIGNED NULL COMMENT '最近一次恢复操作人' AFTER restored_at,
  ADD COLUMN restored_by_name VARCHAR(80) NULL COMMENT '最近一次恢复操作人姓名' AFTER restored_by,
  ADD COLUMN recovery_closed_at DATETIME NULL COMMENT '恢复窗口关闭时间（仅标记，不物理删除）' AFTER restored_by_name,
  ADD KEY idx_os_lifecycle_status_expires (status, expires_at),
  ADD KEY idx_os_reminder_scan (reminder_sent_at, remind_at),
  ADD KEY idx_os_deleted_at (deleted_at),
  ADD KEY idx_os_restore_deadline (restore_deadline),
  ADD KEY idx_os_created_by (created_by);

-- 存量记录按创建时间回填第 5 天提醒点与第 7 天有效期。
UPDATE order_simulations
SET remind_at = COALESCE(remind_at, DATE_ADD(created_at, INTERVAL 5 DAY)),
    expires_at = COALESCE(expires_at, DATE_ADD(created_at, INTERVAL 7 DAY))
WHERE created_at IS NOT NULL
  AND (remind_at IS NULL OR expires_at IS NULL);

CREATE TABLE IF NOT EXISTS order_simulation_operation_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  simulation_id BIGINT UNSIGNED NULL COMMENT '关联订单模拟记录ID；列表/全局任务可为空',
  action VARCHAR(60) NOT NULL COMMENT '动作：list/view/calculate/create/update/delete/extend/restore/lifecycle_*',
  source VARCHAR(20) NOT NULL DEFAULT 'user' COMMENT 'user/scheduler',
  operator_id BIGINT UNSIGNED NULL,
  operator_name VARCHAR(80) NULL,
  operator_role VARCHAR(40) NULL,
  operation_content VARCHAR(1000) NOT NULL COMMENT '操作内容摘要',
  ip VARCHAR(64) NULL,
  user_agent VARCHAR(255) NULL,
  result VARCHAR(20) NOT NULL DEFAULT 'success' COMMENT 'success/failed/skipped',
  error_message VARCHAR(1000) NULL,
  request_id VARCHAR(80) NULL,
  metadata_json JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_os_op_sim (simulation_id, created_at),
  KEY idx_os_op_action (action, created_at),
  KEY idx_os_op_operator (operator_id, created_at),
  KEY idx_os_op_result (result, created_at),
  KEY idx_os_op_source (source, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='订单模拟器用户与定时任务操作审计日志';
