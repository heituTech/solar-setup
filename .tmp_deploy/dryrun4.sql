-- 只读盘点：列出待清理的 E2E 验证数据（不做任何删除）
SELECT id, order_no, customer_name, store_id, status, total_amount, created_by, created_at
FROM sales_orders WHERE customer_name LIKE 'E2E_S%' OR remark LIKE '%E2E 套餐%' OR remark LIKE '%E2E 库存%';
SELECT 'items' AS t, COUNT(*) AS n FROM sales_order_items WHERE order_id IN (SELECT id FROM sales_orders WHERE customer_name LIKE 'E2E_S%')
UNION ALL SELECT 'receipts', COUNT(*) FROM receipts WHERE sales_order_id IN (SELECT id FROM sales_orders WHERE customer_name LIKE 'E2E_S%')
UNION ALL SELECT 'receivables', COUNT(*) FROM receivables WHERE source_type = 'sales_order' AND source_id IN (SELECT id FROM sales_orders WHERE customer_name LIKE 'E2E_S%')
UNION ALL SELECT 'movements_by_e2e_user', COUNT(*) FROM stock_movements WHERE operator_id IN (SELECT id FROM users WHERE username LIKE 'e2e_stock_%')
UNION ALL SELECT 'movements_by_sales_ref', COUNT(*) FROM stock_movements WHERE ref_type = 'sales_order' AND ref_id IN (SELECT id FROM sales_orders WHERE customer_name LIKE 'E2E_S%')
UNION ALL SELECT 'stocks_touched_products', COUNT(*) FROM stocks WHERE store_id = 3 AND product_id IN (24,29,32,34,35)
UNION ALL SELECT 'notifications', COUNT(*) FROM notifications WHERE biz_type = 'sales_order' AND biz_id IN (SELECT id FROM sales_orders WHERE customer_name LIKE 'E2E_S%');
SELECT store_id, product_id, qty FROM stocks ORDER BY product_id;
