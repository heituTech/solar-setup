-- 光伏项目六阶段流程补齐：预约、方案确认、签章、工程准备、装配调试、工具与培训验收

CREATE TABLE IF NOT EXISTS project_survey_appointments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  scheduled_at DATETIME NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'scheduled',
  customer_name VARCHAR(120) NULL,
  customer_confirmed_by BIGINT UNSIGNED NULL,
  customer_confirmed_by_name VARCHAR(80) NULL,
  customer_confirmed_at DATETIME NULL,
  structural_arrived_at DATETIME NULL,
  electrical_arrived_at DATETIME NULL,
  reminder_sent_at DATETIME NULL,
  remark VARCHAR(500) NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_survey_appointment_project (project_id),
  KEY idx_survey_appointment_reminder (scheduled_at, reminder_sent_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS project_solution_confirmations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NULL,
  product_code VARCHAR(40) NULL,
  product_name VARCHAR(160) NULL,
  capacity_kw DECIMAL(12,3) NOT NULL DEFAULT 0,
  reason VARCHAR(500) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  customer_name VARCHAR(120) NULL,
  confirmed_by BIGINT UNSIGNED NULL,
  confirmed_by_name VARCHAR(80) NULL,
  confirmed_at DATETIME NULL,
  remark VARCHAR(500) NULL,
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_solution_confirmation_project (project_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS electrical_quotes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  status ENUM('draft','pending','approved','rejected') NOT NULL DEFAULT 'draft',
  version INT NOT NULL DEFAULT 1,
  total_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  remark VARCHAR(500) NULL,
  merged_quote_id BIGINT UNSIGNED NULL,
  submitted_by BIGINT UNSIGNED NULL,
  submitted_by_name VARCHAR(80) NULL,
  submitted_at DATETIME NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_by_name VARCHAR(80) NULL,
  reviewed_at DATETIME NULL,
  review_remark VARCHAR(500) NULL,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_electrical_quote_project (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS electrical_quote_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  electrical_quote_id BIGINT UNSIGNED NOT NULL,
  item_type ENUM('labor','purchased_material','inventory_material') NOT NULL,
  name VARCHAR(160) NOT NULL,
  spec VARCHAR(255) NULL,
  unit VARCHAR(40) NULL,
  qty DECIMAL(12,3) NOT NULL DEFAULT 0,
  unit_price DECIMAL(14,2) NOT NULL DEFAULT 0,
  amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  product_id BIGINT UNSIGNED NULL,
  remark VARCHAR(255) NULL,
  sort INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_electrical_quote_items (electrical_quote_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS project_construction_preparations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  estimated_days INT NULL,
  milestones JSON NULL,
  method_statement VARCHAR(2000) NULL,
  structural_briefing VARCHAR(2000) NULL,
  structural_briefed_by BIGINT UNSIGNED NULL,
  structural_briefed_at DATETIME NULL,
  electrical_briefing VARCHAR(2000) NULL,
  electrical_briefed_by BIGINT UNSIGNED NULL,
  electrical_briefed_at DATETIME NULL,
  captain_confirmed_by BIGINT UNSIGNED NULL,
  captain_confirmed_by_name VARCHAR(80) NULL,
  captain_confirmed_at DATETIME NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_construction_preparation_project (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS project_assembly_tasks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  box_product_id BIGINT UNSIGNED NULL,
  assigned_to BIGINT UNSIGNED NULL,
  assigned_name VARCHAR(80) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  components JSON NULL,
  test_results JSON NULL,
  remark VARCHAR(1000) NULL,
  started_at DATETIME NULL,
  completed_at DATETIME NULL,
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_assembly_task_project (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS project_commissioning_checks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  check_type VARCHAR(20) NOT NULL,
  checklist JSON NOT NULL,
  result VARCHAR(20) NOT NULL DEFAULT 'draft',
  remark VARCHAR(1000) NULL,
  checked_by BIGINT UNSIGNED NULL,
  checked_by_name VARCHAR(80) NULL,
  checked_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_commissioning_project_type (project_id, check_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS tools (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(160) NOT NULL,
  spec VARCHAR(255) NULL,
  serial_no VARCHAR(80) NULL,
  store_id BIGINT UNSIGNED NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'available',
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_tools_code (code),
  UNIQUE KEY uk_tools_serial (serial_no),
  KEY idx_tools_store_status (store_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS tool_loans (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  loan_no VARCHAR(40) NOT NULL,
  project_id BIGINT UNSIGNED NOT NULL,
  tool_id BIGINT UNSIGNED NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'borrowed',
  borrowed_by BIGINT UNSIGNED NULL,
  borrowed_by_name VARCHAR(80) NULL,
  borrowed_at DATETIME NULL,
  delivered_by BIGINT UNSIGNED NULL,
  delivered_by_name VARCHAR(80) NULL,
  delivered_at DATETIME NULL,
  returned_by BIGINT UNSIGNED NULL,
  returned_by_name VARCHAR(80) NULL,
  returned_at DATETIME NULL,
  remark VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_tool_loans_no (loan_no),
  KEY idx_tool_loans_project (project_id, id),
  KEY idx_tool_loans_tool (tool_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS project_customer_trainings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  trained_at DATETIME NULL,
  topics JSON NOT NULL,
  trainer_id BIGINT UNSIGNED NULL,
  trainer_name VARCHAR(80) NULL,
  customer_name VARCHAR(120) NULL,
  customer_confirmed_by BIGINT UNSIGNED NULL,
  customer_confirmed_by_name VARCHAR(80) NULL,
  customer_confirmed_at DATETIME NULL,
  signature_file_id BIGINT UNSIGNED NULL,
  remark VARCHAR(1000) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_customer_training_project (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

ALTER TABLE contracts
  ADD COLUMN customer_confirmed_by BIGINT UNSIGNED NULL AFTER status,
  ADD COLUMN customer_confirmed_by_name VARCHAR(80) NULL AFTER customer_confirmed_by,
  ADD COLUMN customer_confirmed_at DATETIME NULL AFTER customer_confirmed_by_name,
  ADD COLUMN customer_signature_file_id BIGINT UNSIGNED NULL AFTER customer_confirmed_at,
  ADD COLUMN company_stamped_by BIGINT UNSIGNED NULL AFTER customer_signature_file_id,
  ADD COLUMN company_stamped_by_name VARCHAR(80) NULL AFTER company_stamped_by,
  ADD COLUMN company_stamped_at DATETIME NULL AFTER company_stamped_by_name,
  ADD COLUMN company_stamp_file_id BIGINT UNSIGNED NULL AFTER company_stamped_at;

ALTER TABLE acceptances
  ADD COLUMN checklist JSON NULL AFTER doc_ids,
  ADD COLUMN customer_name VARCHAR(120) NULL AFTER checklist,
  ADD COLUMN customer_signature_file_id BIGINT UNSIGNED NULL AFTER customer_name,
  ADD COLUMN customer_signed_at DATETIME NULL AFTER customer_signature_file_id,
  ADD COLUMN customer_signed_by_name VARCHAR(80) NULL AFTER customer_signed_at;

INSERT IGNORE INTO approval_flows (flow_code, name, biz_type, approver_role, enabled, description) VALUES
  ('ELECTRICAL_QUOTE', '电气工程报价审批', 'electrical_quote', 'store_manager', 1, '电气工程师提交完整电气BOM与人天报价，店长审批后并入方案报价');
