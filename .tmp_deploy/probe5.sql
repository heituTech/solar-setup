SELECT COUNT(*) AS stock_rows, SUM(qty) AS total_qty FROM stocks;
SELECT store_id, product_id, qty, cost_price FROM stocks ORDER BY store_id, product_id LIMIT 10;
SELECT b.parent_product_id, b.qty, c.id AS comp_id, c.code, c.product_type FROM product_bom_items b JOIN products c ON c.id = b.component_product_id WHERE b.parent_product_id = 49 AND b.bom_type = 'sales' LIMIT 10;
