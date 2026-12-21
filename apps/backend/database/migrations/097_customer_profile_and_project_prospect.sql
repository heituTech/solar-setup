-- 客户档案不再维护状态（生命周期由线索/商机状态表达）
-- 项目工单改为绑定商机，客户信息从商机关联的客户档案读取
ALTER TABLE projects
  ADD COLUMN prospect_id BIGINT UNSIGNED NULL AFTER sales_order_id,
  ADD KEY idx_projects_prospect (prospect_id);

ALTER TABLE customers
  DROP INDEX idx_customers_status,
  DROP COLUMN status;

ALTER TABLE customer_refunds
  DROP COLUMN previous_customer_status;
