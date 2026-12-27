-- 125_sales_order_performance_owner.sql
-- 业绩归属人与实际开单人分离：
--   created_by      = 实际执行开单/转单操作的人（审计语义，保持不变）
--   sales_user_id   = 业绩归属人（目标达成、PIP、看板个人口径）
-- 项目单业绩归属 = 商机跟进人(prospects.owner_user_id) > 项目销售(projects.sales_user_id) > 开单人(created_by)
-- 零售单业绩归属 = 开单人（回填时 COALESCE 末位即 created_by）。
-- 说明：本项目迁移按序号顺序执行，历史库若已手工加过同名列，请跳过本迁移或先核对结构。

ALTER TABLE sales_orders
  ADD COLUMN sales_user_id BIGINT UNSIGNED NULL COMMENT '业绩归属人用户ID（目标/PIP口径）；created_by 为实际操作人' AFTER created_by;

ALTER TABLE sales_orders
  ADD KEY idx_sales_orders_sales_user (sales_user_id);

-- 回填历史订单：优先商机归属人，其次项目销售，最后开单人。
UPDATE sales_orders o
LEFT JOIN projects p ON p.sales_order_id = o.id
LEFT JOIN prospects pr ON pr.id = COALESCE(o.prospect_id, p.prospect_id)
SET o.sales_user_id = COALESCE(pr.owner_user_id, p.sales_user_id, o.created_by)
WHERE o.sales_user_id IS NULL;
