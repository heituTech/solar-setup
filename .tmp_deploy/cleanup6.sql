-- 清理最终 E2E 库存验证残留（范围：订单 20、21 及 e2e_stock_ 账号产生的记录）
DELETE FROM stock_movements WHERE ref_type = 'sales_order' AND ref_id IN (20,21);
DELETE FROM stock_movements WHERE operator_id IN (SELECT id FROM users WHERE username LIKE 'e2e_stock_%');
DELETE FROM commission_records WHERE order_id IN (20,21);
DELETE FROM receipts WHERE sales_order_id IN (20,21);
DELETE FROM receivables WHERE source_type = 'sales_order' AND source_id IN (20,21);
DELETE FROM sales_order_items WHERE order_id IN (20,21);
DELETE FROM notifications WHERE biz_type = 'sales_order' AND biz_id IN (20,21);
DELETE FROM sales_orders WHERE id IN (20,21);
DELETE FROM stocks WHERE store_id = 3 AND product_id IN (24,29,32,34,35);
DELETE FROM users WHERE username LIKE 'e2e_stock_%';
SELECT (SELECT COUNT(*) FROM sales_orders WHERE customer_name LIKE 'E2E_S%') AS e2e_orders,
       (SELECT COUNT(*) FROM users WHERE username LIKE 'e2e_stock_%') AS e2e_users,
       (SELECT COUNT(*) FROM stocks) AS stocks,
       (SELECT COUNT(*) FROM stock_movements) AS movements,
       (SELECT COUNT(*) FROM receipts) AS receipts,
       (SELECT COUNT(*) FROM receivables) AS receivables,
       (SELECT COUNT(*) FROM sales_orders WHERE status = 'cancelled') AS cancelled_orders,
       (SELECT COUNT(*) FROM projects) AS projects,
       (SELECT COUNT(*) FROM customers) AS customers,
       (SELECT COUNT(*) FROM users) AS users;
