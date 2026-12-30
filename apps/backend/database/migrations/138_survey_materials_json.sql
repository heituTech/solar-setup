-- 勘测表新增结构材料 / 电气辅材明细（JSON 数组：[{product_id, product_code, product_name, qty, unit}]）
ALTER TABLE surveys
  ADD COLUMN structural_materials JSON NULL AFTER structural_remarks,
  ADD COLUMN electrical_materials JSON NULL AFTER electrical_remarks;
