-- 141：新增「光伏水泵」产品品类（与电池/光伏板/逆变器同属主材）
-- 仅向品类字典插入一行，前端按 CATEGORY_MATERIAL_TAG_MAP 自动联动 material_tag=main_material
INSERT INTO product_categories (code, name, name_en, name_km, sort_order, status)
VALUES ('solar_pump', '光伏水泵', 'Solar Pump', 'ម៉ាស៊ីនបូមទឹកសូឡា', 65, 'active')
ON DUPLICATE KEY UPDATE name = VALUES(name), name_en = VALUES(name_en), name_km = VALUES(name_km), sort_order = VALUES(sort_order), status = 'active';
