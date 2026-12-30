-- 勘测表屋顶类型改多选（逗号分隔），加宽列；电气备注加宽到 1000；新增施工条件评估与结构工程师备注
ALTER TABLE surveys
  MODIFY COLUMN roof_type VARCHAR(255) NULL,
  MODIFY COLUMN electrical_remarks VARCHAR(1000) NULL,
  ADD COLUMN construction_condition VARCHAR(40) NULL AFTER roof_condition,
  ADD COLUMN structural_remarks VARCHAR(1000) NULL AFTER construction_condition;
