-- 清理 E2E_S 验证数据（保留 e2e_stock_ 账号以便复跑）
SET @ids := (SELECT GROUP_CONCAT(id) FROM sales_orders WHERE customer_name LIKE 'E2E_S%');
DELETE FROM stock_movements WHERE ref_type = 'sales_order' AND ref_id IN (SELECT id FROM sales_orders WHERE customer_name LIKE 'E2E_S%');
DELETE FROM stock_movements WHERE ref_type = 'manual';
DELETE FROM receipts WHERE sales_order_id IN (SELECT id FROM sales_orders WHERE customer_name LIKE 'E2E_S%');
DELETE FROM receivables WHERE source_type = 'sales_order' AND source_id IN (SELECT id FROM sales_orders WHERE customer_name LIKE 'E2E_S%');
DELETE FROM sales_order_items WHERE order_id IN (SELECT id FROM sales_orders WHERE customer_name LIKE 'E2E_S%');
DELETE FROM notifications WHERE biz_type = 'sales_order' AND biz_id IN (SELECT id FROM sales_orders WHERE customer_name LIKE 'E2E_S%');
DELETE FROM sales_orders WHERE customer_name LIKE 'E2E_S%';
DELETE FROM stocks;
DELETE FROM commission_records WHERE order_no LIKE 'SO%' AND order_no IN ('SO20261215-0005','SO20261215-0006','SO20261215-0007');
SELECT (SELECT COUNT(*) FROM sales_orders WHERE customer_name LIKE 'E2E_S%') AS e2e_orders,
       (SELECT COUNT(*) FROM stocks) AS stocks,
       (SELECT COUNT(*) FROM stock_movements) AS movements,
       (SELECT COUNT(*) FROM receipts WHERE sales_order_id IS NOT NULL) AS order_receipts;
