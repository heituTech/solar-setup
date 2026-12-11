-- Lead 状态机迁移：new/following/converted/lost -> 新的 7 状态体系
-- 同时更新业务状态规则，保证有效线索统计口径平滑切换

UPDATE leads SET status = CASE
  WHEN status = 'new' AND owner_user_id IS NULL THEN 'unassigned'
  WHEN status = 'new' THEN 'assigned'
  WHEN status = 'following' THEN 'contacted'
  WHEN status = 'converted' THEN 'qualified'
  WHEN status = 'lost' THEN 'lost_lead'
  ELSE status
END;

-- 业务状态规则增加 prospect 域
ALTER TABLE business_status_rules
  MODIFY COLUMN domain ENUM('lead','prospect','customer','order') NOT NULL;

-- 旧 lead 规则停用，避免与新状态重复统计
UPDATE business_status_rules SET enabled = 0 WHERE domain = 'lead';

INSERT INTO business_status_rules (domain, status, category, name, enabled) VALUES
  ('lead', 'new', 'valid_lead', '新建', 1),
  ('lead', 'unassigned', 'valid_lead', '未分配', 1),
  ('lead', 'assigned', 'valid_lead', '已分配', 1),
  ('lead', 'contacted', 'valid_lead', '已联系', 1),
  ('lead', 'qualified', 'valid_lead', '已合格', 1),
  ('lead', 'disqualified', 'exclude', '不合格', 1),
  ('lead', 'lost_lead', 'exclude', '流失线索', 1)
ON DUPLICATE KEY UPDATE
  category = VALUES(category), name = VALUES(name), enabled = VALUES(enabled);
