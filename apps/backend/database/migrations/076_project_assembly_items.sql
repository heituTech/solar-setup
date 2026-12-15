-- 装配项支持多个电柜/电箱：由电气工程师自行填写名称与物料来源（库存领料或外购）
ALTER TABLE project_assembly_tasks DROP INDEX uk_assembly_task_project;

ALTER TABLE project_assembly_tasks
  ADD COLUMN assembly_name VARCHAR(120) NULL AFTER project_id,
  ADD COLUMN assembly_type VARCHAR(40) NULL AFTER assembly_name,
  ADD COLUMN purpose VARCHAR(200) NULL AFTER assembly_type,
  ADD COLUMN material_source VARCHAR(20) NULL AFTER purpose,
  ADD COLUMN purchase_supplier VARCHAR(120) NULL AFTER material_source,
  ADD COLUMN purchase_amount DECIMAL(12,2) NULL AFTER purchase_supplier,
  ADD COLUMN issue_id BIGINT UNSIGNED NULL AFTER purchase_amount;

CREATE INDEX idx_assembly_project ON project_assembly_tasks (project_id);
