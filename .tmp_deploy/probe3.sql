SELECT product_type, COUNT(*) AS n, MIN(id) AS min_id FROM products GROUP BY product_type;
SELECT id, code, name, product_type, category FROM products WHERE product_type = 'product' ORDER BY id LIMIT 3;
SELECT id, code, name, product_type FROM products WHERE product_type IN ('package','combination','service') ORDER BY product_type, id LIMIT 5;
SELECT store_id, product_id, qty FROM stocks WHERE store_id = 3 ORDER BY product_id LIMIT 6;
SELECT COUNT(*) AS open_issues FROM material_issues WHERE status IN ('pending','approved');
