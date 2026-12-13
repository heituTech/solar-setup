-- 项目多工程师指派：店长可同时安排电气工程师与结构工程师到场勘测
CREATE TABLE IF NOT EXISTS project_engineers (
  project_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  role_type ENUM('electrical','structural') NOT NULL,
  engineer_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (project_id, user_id),
  KEY idx_project_engineers_user (user_id),
  KEY idx_project_engineers_role (project_id, role_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 回填历史项目的单一勘测员，保证老数据权限不丢失
INSERT IGNORE INTO project_engineers (project_id, user_id, role_type, engineer_name)
SELECT p.id, p.surveyor_id,
       CASE WHEN u.role = 'structural_engineer' THEN 'structural' ELSE 'electrical' END,
       p.surveyor_name
FROM projects p
JOIN users u ON u.id = p.surveyor_id
WHERE p.surveyor_id IS NOT NULL;

-- 电气勘测数据：交/直流线缆产品与线长，审批报价时自动生成线缆明细
ALTER TABLE surveys
  ADD COLUMN ac_cable_product_id BIGINT UNSIGNED NULL AFTER photo_ids,
  ADD COLUMN ac_cable_length DECIMAL(10,2) NULL AFTER ac_cable_product_id,
  ADD COLUMN dc_cable_product_id BIGINT UNSIGNED NULL AFTER ac_cable_length,
  ADD COLUMN dc_cable_length DECIMAL(10,2) NULL AFTER dc_cable_product_id,
  ADD COLUMN electrical_remarks VARCHAR(500) NULL AFTER dc_cable_length;
