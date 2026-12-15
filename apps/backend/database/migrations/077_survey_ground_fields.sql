-- 勘测表支持地面电站：土地性质、基础形式、并网点距离；记录场地类型
ALTER TABLE surveys
  ADD COLUMN site_type VARCHAR(20) NULL AFTER project_id,
  ADD COLUMN land_type VARCHAR(80) NULL AFTER roof_condition,
  ADD COLUMN foundation_type VARCHAR(80) NULL AFTER land_type,
  ADD COLUMN grid_distance DECIMAL(8,2) NULL AFTER foundation_type;
