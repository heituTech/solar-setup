-- 线索公共池 / 自主获取、来源与认领记录

ALTER TABLE leads
  ADD COLUMN lead_mode ENUM('public','self') NOT NULL DEFAULT 'self' AFTER status,
  ADD COLUMN source VARCHAR(40) NOT NULL DEFAULT 'store' AFTER lead_mode,
  ADD COLUMN claimed_by BIGINT UNSIGNED NULL AFTER owner_user_name,
  ADD COLUMN claimed_by_name VARCHAR(80) NULL AFTER claimed_by,
  ADD COLUMN claimed_at DATETIME NULL AFTER claimed_by_name,
  ADD KEY idx_leads_store_phone (store_id, phone);

UPDATE leads SET
  lead_mode = 'self',
  source = 'store_visit',
  claimed_by = owner_user_id,
  claimed_by_name = owner_user_name,
  claimed_at = created_at
WHERE lead_mode = 'self';
