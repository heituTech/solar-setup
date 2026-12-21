-- 项目基础信息：去掉系统类型，改为是否有电网接通
ALTER TABLE projects
  ADD COLUMN has_grid_connection TINYINT(1) NULL DEFAULT NULL AFTER system_type;
