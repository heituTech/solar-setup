-- 产品主数据新增物料分类标签：主材 / 电气辅材 / 结构材料

ALTER TABLE products
  ADD COLUMN material_tag VARCHAR(40) NULL AFTER category,
  ADD KEY idx_products_material_tag (material_tag);

-- 历史物料按现有分类回填默认标签，保证按角色过滤后原有物料仍可选
UPDATE products
SET material_tag = CASE
  WHEN category = 'bracket' THEN 'structural_material'
  WHEN category IN ('cable', 'distribution_box') THEN 'electrical_auxiliary'
  ELSE 'main_material'
END
WHERE product_type = 'material'
  AND material_tag IS NULL;
