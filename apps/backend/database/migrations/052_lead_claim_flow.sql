-- 线索认领流转阶段：manager 待店长认领 / clerk 待店员认领 / claimed 已分配
ALTER TABLE leads
  ADD COLUMN claim_stage VARCHAR(20) NOT NULL DEFAULT 'clerk' AFTER lead_mode,
  ADD KEY idx_leads_claim_stage (claim_stage);

-- 已有负责人视为已分配
UPDATE leads SET claim_stage = 'claimed' WHERE owner_user_id IS NOT NULL;

-- 历史未分配线索按创建人角色回填：管理员创建待店长认领，店长/店员创建待店员认领
UPDATE leads l
JOIN users u ON u.id = l.created_by
SET l.claim_stage = IF(u.role = 'admin', 'manager', 'clerk')
WHERE l.owner_user_id IS NULL;
