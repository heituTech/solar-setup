-- 只读：确认 E2E_S 客户 32/34/37/38 是否还有任何业务引用（全为 0 才可删除）
SELECT 'commission_records' t, COUNT(*) n FROM commission_records WHERE customer_id IN (32,34,37,38)
UNION ALL SELECT 'customer_delete_requests', COUNT(*) FROM customer_delete_requests WHERE customer_id IN (32,34,37,38)
UNION ALL SELECT 'customer_level_change_requests', COUNT(*) FROM customer_level_change_requests WHERE customer_id IN (32,34,37,38)
UNION ALL SELECT 'customer_owner_change_requests', COUNT(*) FROM customer_owner_change_requests WHERE customer_id IN (32,34,37,38)
UNION ALL SELECT 'customer_refunds', COUNT(*) FROM customer_refunds WHERE customer_id IN (32,34,37,38)
UNION ALL SELECT 'lead_duplicate_arbitrations', COUNT(*) FROM lead_duplicate_arbitrations WHERE customer_id IN (32,34,37,38)
UNION ALL SELECT 'leads', COUNT(*) FROM leads WHERE customer_id IN (32,34,37,38)
UNION ALL SELECT 'projects', COUNT(*) FROM projects WHERE customer_id IN (32,34,37,38)
UNION ALL SELECT 'prospects', COUNT(*) FROM prospects WHERE customer_id IN (32,34,37,38)
UNION ALL SELECT 'sales_orders', COUNT(*) FROM sales_orders WHERE customer_id IN (32,34,37,38)
UNION ALL SELECT 'service_orders', COUNT(*) FROM service_orders WHERE customer_id IN (32,34,37,38)
UNION ALL SELECT 'service_requests', COUNT(*) FROM service_requests WHERE customer_id IN (32,34,37,38);
