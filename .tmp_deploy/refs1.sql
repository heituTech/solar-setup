-- 只读：列出所有含 customer_id 的表
SELECT TABLE_NAME FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = 'solar_erp' AND COLUMN_NAME = 'customer_id' ORDER BY TABLE_NAME;
