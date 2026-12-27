-- 修复线索「已分配负责人但状态/认领阶段仍为未分配」的历史脏数据。
-- 成因：分配弹窗曾把显式的 status=unassigned 与 owner_user_id 一起提交，
-- 后端仅在未传 status 时补 assigned；无主线索经「移交」入口指派时也未回写状态。
-- 口径：owner_user_id 非空即视为已完成分配，status 统一为 assigned、claim_stage 统一为 claimed。
-- 幂等：只更新仍处于矛盾状态的行，重复执行不产生影响。

UPDATE leads
SET status = 'assigned'
WHERE owner_user_id IS NOT NULL
  AND status = 'unassigned';

UPDATE leads
SET claim_stage = 'claimed'
WHERE owner_user_id IS NOT NULL
  AND (claim_stage IS NULL OR claim_stage <> 'claimed');
