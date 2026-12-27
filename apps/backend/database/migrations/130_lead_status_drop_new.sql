-- 收敛线索初始状态枚举：历史值 new（新建）与 unassigned（未分配）在当前
-- owner_user_id + claim_stage 模型下语义重复（是否已分配由负责人/认领阶段表达）。
-- 统一按是否已有负责人把残留 new 归一到 assigned / unassigned，与迁移 060、129 同口径，幂等。

UPDATE leads SET status = 'assigned' WHERE status = 'new' AND owner_user_id IS NOT NULL;
UPDATE leads SET status = 'unassigned' WHERE status = 'new' AND owner_user_id IS NULL;
