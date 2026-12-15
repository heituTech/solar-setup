SELECT b.parent_product_id, b.qty, c.id AS comp_id, c.code, c.product_type FROM product_bom_items b JOIN products c ON c.id = b.component_product_id WHERE b.parent_product_id = 41 AND b.bom_type = 'combination';
SELECT id, code, name, unit, cost_price FROM products WHERE id IN (24, 29, 32);
