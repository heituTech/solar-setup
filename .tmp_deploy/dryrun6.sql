SELECT id, name, phone, created_at FROM customers WHERE name LIKE 'E2E%' OR name LIKE '%Retail%' ORDER BY id;
SELECT id, username, role, status, created_at FROM users ORDER BY id;
SELECT id, store_id, product_id, type, qty, operator_id, operator_name, ref_type, ref_id, remark, created_at FROM stock_movements ORDER BY id;
