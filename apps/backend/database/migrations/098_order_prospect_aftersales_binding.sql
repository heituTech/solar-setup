-- 订单与商机一一对应：零售订单可选绑定商机，项目订单继承项目商机
ALTER TABLE sales_orders
  ADD COLUMN prospect_id BIGINT UNSIGNED NULL AFTER customer_id,
  ADD KEY idx_sales_orders_prospect (prospect_id);

-- 售后工单必须绑定项目订单或零售订单
ALTER TABLE service_requests
  ADD COLUMN sales_order_id BIGINT UNSIGNED NULL AFTER project_id,
  ADD KEY idx_req_sales_order (sales_order_id);

ALTER TABLE service_orders
  ADD COLUMN sales_order_id BIGINT UNSIGNED NULL AFTER project_id,
  ADD KEY idx_order_sales_order (sales_order_id);
