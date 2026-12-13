-- 线索/商机问卷归位：问卷在转商机时填写，商机保存问卷明细
-- 客户新增合作类型（其他光伏安装商/经销商），并按订单量与订单总额自动分级

ALTER TABLE prospects
  ADD COLUMN quiz_willingness INT NULL AFTER level_score,
  ADD COLUMN quiz_requirement INT NULL AFTER quiz_willingness,
  ADD COLUMN quiz_budget INT NULL AFTER quiz_requirement,
  ADD COLUMN quiz_timeline INT NULL AFTER quiz_budget,
  ADD COLUMN quiz_authority INT NULL AFTER quiz_timeline,
  ADD COLUMN quiz_total INT NULL AFTER quiz_authority;

-- 历史商机：用线索原问卷补全，后续可在商机页更新
UPDATE prospects p
JOIN leads l ON l.id = p.lead_id
SET p.quiz_willingness = l.quiz_willingness,
    p.quiz_requirement = l.quiz_requirement,
    p.quiz_budget = l.quiz_budget,
    p.quiz_timeline = l.quiz_timeline,
    p.quiz_authority = l.quiz_authority,
    p.quiz_total = l.quiz_total
WHERE p.quiz_total IS NULL;

UPDATE prospects SET level_score = quiz_total, level_id = NULL, level_name = NULL;
UPDATE prospects p
JOIN prospect_levels pl
  ON pl.status = 'active' AND pl.min_score IS NOT NULL AND pl.max_score IS NOT NULL
 AND p.level_score BETWEEN pl.min_score AND pl.max_score
SET p.level_id = pl.id, p.level_name = pl.name
WHERE p.level_score IS NOT NULL;

ALTER TABLE customers
  ADD COLUMN partner_type VARCHAR(20) NOT NULL DEFAULT 'none' AFTER customer_type,
  ADD COLUMN order_count INT NOT NULL DEFAULT 0 AFTER total_won_amount,
  ADD COLUMN order_amount DECIMAL(14,2) NOT NULL DEFAULT 0 AFTER order_count,
  ADD KEY idx_customers_partner_type (partner_type);

-- 客户重要性分级：按有效订单数量与订单总额统计
UPDATE customers c
LEFT JOIN (
  SELECT customer_id, COUNT(*) AS cnt, SUM(total_amount) AS amount
  FROM sales_orders
  WHERE customer_id IS NOT NULL AND status <> 'cancelled'
  GROUP BY customer_id
) o ON o.customer_id = c.id
SET c.order_count = COALESCE(o.cnt, 0),
    c.order_amount = COALESCE(o.amount, 0),
    c.tier = CASE
      WHEN COALESCE(o.amount, 0) >= 100000 OR COALESCE(o.cnt, 0) >= 10 THEN 'strategic'
      WHEN COALESCE(o.amount, 0) >= 30000 OR COALESCE(o.cnt, 0) >= 5 THEN 'key'
      WHEN COALESCE(o.cnt, 0) >= 1 THEN 'normal'
      ELSE 'dormant'
    END,
    c.tier_name = CASE
      WHEN COALESCE(o.amount, 0) >= 100000 OR COALESCE(o.cnt, 0) >= 10 THEN '战略客户'
      WHEN COALESCE(o.amount, 0) >= 30000 OR COALESCE(o.cnt, 0) >= 5 THEN '重点客户'
      WHEN COALESCE(o.cnt, 0) >= 1 THEN '普通客户'
      ELSE '沉睡客户'
    END,
    c.tier_updated_at = NOW();
