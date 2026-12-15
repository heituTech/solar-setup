-- 清理已盘点的 E2E 库存验证数据（范围已由 dryrun4 确认：订单 15、17 及其关联记录）
DELETE FROM stock_movements WHERE ref_type = 'sales_order' AND ref_id IN (15,17);
DELETE FROM stock_movements WHERE operator_id IN (SELECT id FROM users WHERE username LIKE 'e2e_stock_%');
DELETE FROM receipts WHERE sales_order_id IN (15,17);
DELETE FROM receivables WHERE source_type = 'sales_order' AND source_id IN (15,17);
DELETE FROM sales_order_items WHERE order_id IN (15,17);
DELETE FROM notifications WHERE biz_type = 'sales_order' AND biz_id IN (15,17);
DELETE FROM sales_orders WHERE id IN (15,17);
DELETE FROM stocks WHERE store_id = 3 AND product_id IN (24,29,32,34,35);
SELECT (SELECT COUNT(*) FROM sales_orders WHERE customer_name LIKE 'E2E_S%') AS e2e_orders,
       (SELECT COUNT(*) FROM stocks WHERE store_id = 3) AS stocks_store3,
       (SELECT COUNT(*) FROM stock_movements WHERE operator_id IN (SELECT id FROM users WHERE username LIKE 'e2e_stock_%')) AS e2e_movements,
       (SELECT COUNT(*) FROM receipts WHERE sales_order_id IS NOT NULL) AS order_receipts,
       (SELECT COUNT(*) FROM receivables WHERE source_type = 'sales_order') AS order_receivables;
