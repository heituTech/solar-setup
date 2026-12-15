-- 收尾：删除零售单自动创建的 E2E_S 客户，以及 2026-12-02 遗留的 TEST_E2E 库存流水（产品 38 已删除）
DELETE FROM customers WHERE id IN (32,34,37,38) AND name = 'E2E_S Retail';
DELETE FROM stock_movements WHERE id IN (1,2,3,4) AND remark LIKE '%TEST_E2E%';
SELECT (SELECT COUNT(*) FROM customers) AS customers,
       (SELECT COUNT(*) FROM customers WHERE name LIKE 'E2E%') AS e2e_customers,
       (SELECT COUNT(*) FROM stock_movements) AS movements,
       (SELECT COUNT(*) FROM stocks) AS stocks,
       (SELECT COUNT(*) FROM users) AS users,
       (SELECT COUNT(*) FROM sales_orders) AS sales_orders,
       (SELECT COUNT(*) FROM projects) AS projects;
