-- 方案 A：分级回归售前，客户只承载成交结果
--   线索：线索质量分级（问卷总分 A/B/C/D）
--   商机：商机价值等级（成交金额 × 阶段），字典由 customer_levels 更名而来
--   客户：按累计成交额自动分层（战略/重点/普通/沉睡），不再手工分级

-- 1. 分级字典更名：客户分级 → 商机等级
RENAME TABLE customer_levels TO prospect_levels;

UPDATE IGNORE sys_sequences SET name = 'prospect_level' WHERE name = 'customer_level';

-- 2. 商机增加等级字段（等级分 0-100，按金额与阶段自动计算）
ALTER TABLE prospects
  ADD COLUMN level_id BIGINT UNSIGNED NULL AFTER source,
  ADD COLUMN level_name VARCHAR(80) NULL AFTER level_id,
  ADD COLUMN level_score INT NULL AFTER level_name,
  ADD KEY idx_prospects_level (level_id);

-- 历史商机：先按金额与阶段算价值分，再映射到等级字典
UPDATE prospects p SET p.level_score =
  (CASE
    WHEN GREATEST(COALESCE(p.expected_amount, 0), COALESCE(p.won_amount, 0)) >= 100000 THEN 50
    WHEN GREATEST(COALESCE(p.expected_amount, 0), COALESCE(p.won_amount, 0)) >= 50000 THEN 40
    WHEN GREATEST(COALESCE(p.expected_amount, 0), COALESCE(p.won_amount, 0)) >= 20000 THEN 30
    WHEN GREATEST(COALESCE(p.expected_amount, 0), COALESCE(p.won_amount, 0)) >= 5000 THEN 20
    WHEN GREATEST(COALESCE(p.expected_amount, 0), COALESCE(p.won_amount, 0)) > 0 THEN 10
    ELSE 0
  END)
  + (CASE p.status
    WHEN 'won' THEN 50
    WHEN 'negotiating' THEN 35
    WHEN 'quoted' THEN 25
    WHEN 'in_progress' THEN 15
    WHEN 'on_hold' THEN 5
    ELSE 0
  END)
WHERE p.level_score IS NULL;

UPDATE prospects p
JOIN prospect_levels pl
  ON pl.status = 'active' AND pl.min_score IS NOT NULL AND pl.max_score IS NOT NULL
 AND p.level_score BETWEEN pl.min_score AND pl.max_score
SET p.level_id = pl.id, p.level_name = pl.name
WHERE p.level_id IS NULL;

-- 3. 线索增加质量分级（问卷 80/60/40 与既有口径一致）
ALTER TABLE leads
  ADD COLUMN quiz_grade VARCHAR(2) NULL AFTER quiz_total,
  ADD KEY idx_leads_quiz_grade (quiz_grade);

UPDATE leads SET quiz_grade = CASE
  WHEN quiz_total >= 80 THEN 'A'
  WHEN quiz_total >= 60 THEN 'B'
  WHEN quiz_total >= 40 THEN 'C'
  ELSE 'D'
END
WHERE quiz_total IS NOT NULL AND quiz_grade IS NULL;

-- 4. 客户价值分层：按累计成交额自动计算
ALTER TABLE customers
  ADD COLUMN tier VARCHAR(20) NULL AFTER status,
  ADD COLUMN tier_name VARCHAR(40) NULL AFTER tier,
  ADD COLUMN tier_updated_at DATETIME NULL AFTER tier_name,
  ADD COLUMN total_won_amount DECIMAL(14,2) NOT NULL DEFAULT 0 AFTER tier_updated_at,
  ADD KEY idx_customers_tier (tier);

UPDATE customers c
LEFT JOIN (
  SELECT customer_id, SUM(won_amount) AS amount
  FROM prospects
  WHERE status = 'won' AND customer_id IS NOT NULL
  GROUP BY customer_id
) w ON w.customer_id = c.id
SET c.total_won_amount = COALESCE(w.amount, 0),
    c.tier = CASE
      WHEN COALESCE(w.amount, 0) >= 100000 THEN 'strategic'
      WHEN COALESCE(w.amount, 0) >= 30000 THEN 'key'
      WHEN COALESCE(w.amount, 0) > 0 THEN 'normal'
      ELSE 'dormant'
    END,
    c.tier_name = CASE
      WHEN COALESCE(w.amount, 0) >= 100000 THEN '战略客户'
      WHEN COALESCE(w.amount, 0) >= 30000 THEN '重点客户'
      WHEN COALESCE(w.amount, 0) > 0 THEN '普通客户'
      ELSE '沉睡客户'
    END,
    c.tier_updated_at = NOW();
