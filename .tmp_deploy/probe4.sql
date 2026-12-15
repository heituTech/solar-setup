SHOW COLUMNS FROM products;
SELECT product_type, category, COUNT(*) AS n FROM products GROUP BY product_type, category ORDER BY product_type, category;
SELECT id, code, name, product_type, category, is_service FROM products WHERE name LIKE '%服务%' OR code LIKE 'SVC%' LIMIT 5;
SELECT COUNT(*) AS stock_rows, SUM(qty) AS total_qty FROM stocks;
SELECT store_id, product_id, qty FROM stocks ORDER BY store_id, product_id LIMIT 8;
