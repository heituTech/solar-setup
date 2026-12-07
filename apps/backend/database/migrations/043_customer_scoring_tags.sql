-- 客户评分分级（A/B/C/D）+ 客户标签
-- 评分维度：规模 / 紧迫度 / 回款可靠性 / 施工难度，各 25 分，总分 100
-- 分级阈值：>=80 A；60-79 B；40-59 C；<40 D

ALTER TABLE customer_levels
  ADD COLUMN name_en VARCHAR(120) NULL AFTER name,
  ADD COLUMN description_en VARCHAR(500) NULL AFTER description,
  ADD COLUMN min_score INT NULL AFTER sort,
  ADD COLUMN max_score INT NULL AFTER min_score,
  ADD COLUMN recommended_package VARCHAR(80) NULL AFTER max_score,
  ADD COLUMN response_hours INT NULL AFTER recommended_package,
  ADD COLUMN schedule_policy VARCHAR(255) NULL AFTER response_hours;

-- 将默认三级升级为 A/B/C/D 四级并写入英文说明与服务策略
UPDATE customer_levels SET
  name = 'A级高价值重点客户',
  name_en = 'Grade A - High-Value Key Customer',
  description = '优先勘测施工、主推Pro套餐、24h响应、优先售后',
  description_en = 'Priority survey and installation; Pro package recommended; 24-hour response; priority after-sales service.',
  min_score = 80, max_score = 100, recommended_package = 'Pro', response_hours = 24,
  schedule_policy = 'Priority scheduling', sort = 10
WHERE code = 'LV0001';

UPDATE customer_levels SET
  name = 'B级标准优质客户',
  name_en = 'Grade B - Standard Quality Customer',
  description = '常规排期、主推Smart套餐、48h响应',
  description_en = 'Regular scheduling; Smart package recommended; 48-hour response.',
  min_score = 60, max_score = 79, recommended_package = 'Smart', response_hours = 48,
  schedule_policy = 'Regular schedule', sort = 20
WHERE code = 'LV0002';

UPDATE customer_levels SET
  name = 'C级潜力普通客户',
  name_en = 'Grade C - Potential Customer',
  description = '空档施工、主推Economic套餐、3-7天安排',
  description_en = 'Schedule in idle slots; Economic package recommended; arranged within 3-7 days.',
  min_score = 40, max_score = 59, recommended_package = 'Economic', response_hours = 72,
  schedule_policy = 'Arrange within 3-7 days', sort = 30
WHERE code = 'LV0003';

INSERT INTO customer_levels
  (code, name, name_en, description, description_en, min_score, max_score,
   recommended_package, response_hours, schedule_policy, sort, status)
SELECT 'LV0004', 'D级低价值/风险客户', 'Grade D - Low-Value / Risk Customer',
  '不主动上门排工、仅线上答疑',
  'No proactive on-site scheduling; online support only.',
  0, 39, NULL, NULL, 'No proactive on-site scheduling', 40, 'active'
WHERE NOT EXISTS (SELECT 1 FROM customer_levels WHERE code = 'LV0004');

-- 校准分级编码序列，避免新增分级与 LV0004 冲突
INSERT INTO sys_sequences (name, period, seq_value)
SELECT 'customer_level', 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0)
FROM customer_levels
ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value));

ALTER TABLE customers
  ADD COLUMN score_scale INT NULL AFTER customer_level_name,
  ADD COLUMN score_urgency INT NULL AFTER score_scale,
  ADD COLUMN score_payment INT NULL AFTER score_urgency,
  ADD COLUMN score_difficulty INT NULL AFTER score_payment,
  ADD COLUMN total_score INT NULL AFTER score_difficulty,
  ADD COLUMN customer_type VARCHAR(20) NULL AFTER total_score,
  ADD COLUMN grid_type VARCHAR(20) NULL AFTER customer_type,
  ADD COLUMN risk_level VARCHAR(20) NULL AFTER grid_type,
  ADD KEY idx_customers_score (total_score),
  ADD KEY idx_customers_tags (customer_type, grid_type, risk_level);

-- 分级名称变更后同步客户档案上的冗余名称
UPDATE customers c
JOIN customer_levels l ON l.id = c.customer_level_id
SET c.customer_level_name = l.name;
