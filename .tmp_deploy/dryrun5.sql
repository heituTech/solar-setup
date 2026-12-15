SELECT id, order_no, customer_name, status FROM sales_orders WHERE customer_name LIKE 'E2E_S%' ORDER BY id;
SELECT 'items' AS t, COUNT(*) AS n FROM sales_order_items WHERE order_id IN (SELECT id FROM sales_orders WHERE customer_name LIKE 'E2E_S%')
UNION ALL SELECT 'receipts', COUNT(*) FROM receipts WHERE sales_order_id IN (SELECT id FROM sales_orders WHERE customer_name LIKE 'E2E_S%')
UNION ALL SELECT 'receivables', COUNT(*) FROM receivables WHERE source_type = 'sales_order' AND source_id IN (SELECT id FROM sales_orders WHERE customer_name LIKE 'E2E_S%')
UNION ALL SELECT 'movements', COUNT(*) FROM stock_movements WHERE operator_id IN (SELECT id FROM users WHERE username LIKE 'e2e_stock_%')
UNION ALL SELECT 'stocks', COUNT(*) FROM stocks WHERE store_id = 3 AND product_id IN (24,29,32,34,35)
UNION ALL SELECT 'users', COUNT(*) FROM users WHERE username LIKE 'e2e_stock_%';
