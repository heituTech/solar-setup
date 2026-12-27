-- 订单退款流程统一：退款资金凭证 + 提成月度锁账 + 退款负向提成调整台账 + 审批中心退款审批流
-- 全部为加列/加表/加种子，向前兼容，不修改、不删除历史数据。

-- 1) 退款单补资金凭证（退款方式与外部流水/凭证号；不新建资金收支表，customer_refunds 即退款台账）
ALTER TABLE customer_refunds
  ADD COLUMN refund_method VARCHAR(20) NULL COMMENT 'cash/bank_transfer/original_route/other' AFTER reason,
  ADD COLUMN voucher_no VARCHAR(80) NULL COMMENT '退款流水号/凭证号' AFTER refund_method;

-- 2) 提成月度锁账：确认月度账单后锁定该店该月提成记录，跨月退款不再改写原记录
CREATE TABLE IF NOT EXISTS commission_month_locks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  store_id BIGINT UNSIGNED NOT NULL,
  rule_month CHAR(7) NOT NULL,
  note VARCHAR(255) NULL,
  locked_by BIGINT UNSIGNED NULL,
  locked_by_name VARCHAR(80) NULL,
  locked_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_commission_month_lock (store_id, rule_month),
  KEY idx_commission_month_locks_month (rule_month)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3) 退款负向提成调整台账：锁账月之后发生的退款，按退款发生月生成负向提成/当量调整，进入当月汇总与账单
CREATE TABLE IF NOT EXISTS commission_refund_adjustments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  store_id BIGINT UNSIGNED NULL,
  rule_month CHAR(7) NOT NULL COMMENT '调整计入的提成月份（退款完成月）',
  refund_id BIGINT UNSIGNED NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  commission_id BIGINT UNSIGNED NULL COMMENT '对应的原 commission_records.id（若有）',
  user_id BIGINT UNSIGNED NOT NULL,
  user_name VARCHAR(80) NULL,
  amount DECIMAL(14,2) NOT NULL DEFAULT 0 COMMENT '负向提成金额（扣减为负）',
  credit DECIMAL(8,3) NOT NULL DEFAULT 0 COMMENT '负向成交当量（扣减为负）',
  kind VARCHAR(30) NOT NULL DEFAULT 'refund_reversal',
  reason VARCHAR(500) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_cra_store_month (store_id, rule_month),
  KEY idx_cra_refund (refund_id),
  KEY idx_cra_order (order_id),
  KEY idx_cra_user_month (user_id, rule_month)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4) 审批中心接入客户退款两级审批（店长初审 → 管理员终审）；INSERT IGNORE 保证可重复执行
INSERT IGNORE INTO approval_flows (flow_code, name, biz_type, approver_role, enabled, description) VALUES
  ('CUSTOMER_REFUND', '客户退款审批', 'customer_refund', 'store_manager', 1, '店长初审通过后转系统管理员终审，终审通过后完成退款并冲正提成');
