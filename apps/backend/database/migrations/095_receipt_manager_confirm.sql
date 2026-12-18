-- 项目收款需销售经理确认：收款单先进入待确认状态，销售经理确认后再核销应收
ALTER TABLE receipts
  MODIFY COLUMN status VARCHAR(20) NOT NULL DEFAULT 'pending',
  ADD COLUMN confirmed_by BIGINT UNSIGNED NULL AFTER operator_name,
  ADD COLUMN confirmed_by_name VARCHAR(80) NULL AFTER confirmed_by,
  ADD COLUMN confirmed_at DATETIME NULL AFTER confirmed_by_name,
  ADD KEY idx_receipts_status (status);
