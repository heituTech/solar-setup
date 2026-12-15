-- 光伏交付流程修订：需求确认、合规留档、工期确认、付款门禁、安全交底、变更单、验收改序与售后 SLA

CREATE TABLE IF NOT EXISTS project_requirement_sheets (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  revision INT NOT NULL DEFAULT 1,
  appliances JSON NULL,
  daily_usage_kwh DECIMAL(12,2) NOT NULL DEFAULT 0,
  night_usage_kwh DECIMAL(12,2) NOT NULL DEFAULT 0,
  site_type VARCHAR(20) NOT NULL DEFAULT 'roof',
  has_main_power TINYINT NOT NULL DEFAULT 0,
  meter_verified TINYINT NOT NULL DEFAULT 0,
  meter_reference VARCHAR(160) NULL,
  capacity_kw DECIMAL(12,3) NOT NULL DEFAULT 0,
  summary VARCHAR(2000) NULL,
  prescreen_status VARCHAR(20) NOT NULL DEFAULT 'pending',
  prescreen_note VARCHAR(500) NULL,
  prescreened_by BIGINT UNSIGNED NULL,
  prescreened_by_name VARCHAR(80) NULL,
  prescreened_at DATETIME NULL,
  confirm_channel VARCHAR(20) NULL,
  signature_file_id BIGINT UNSIGNED NULL,
  customer_name VARCHAR(120) NULL,
  confirmed_by BIGINT UNSIGNED NULL,
  confirmed_by_name VARCHAR(80) NULL,
  confirmed_at DATETIME NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_requirement_sheet_project (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS project_compliance_checks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  ownership_type VARCHAR(20) NOT NULL DEFAULT 'unknown',
  needs_permission TINYINT NOT NULL DEFAULT 0,
  permission_status VARCHAR(20) NOT NULL DEFAULT 'none',
  permission_file_id BIGINT UNSIGNED NULL,
  note VARCHAR(500) NULL,
  checked_by BIGINT UNSIGNED NULL,
  checked_by_name VARCHAR(80) NULL,
  checked_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_compliance_check_project (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS project_safety_briefings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  topics JSON NULL,
  attendees JSON NULL,
  file_ids JSON NULL,
  briefing_at DATETIME NULL,
  briefed_by BIGINT UNSIGNED NULL,
  briefed_by_name VARCHAR(80) NULL,
  captain_confirmed_by BIGINT UNSIGNED NULL,
  captain_confirmed_by_name VARCHAR(80) NULL,
  captain_confirmed_at DATETIME NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  remark VARCHAR(1000) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_safety_briefing_project (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS project_change_orders (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  change_no VARCHAR(40) NOT NULL,
  project_id BIGINT UNSIGNED NOT NULL,
  scope VARCHAR(1000) NOT NULL,
  reason VARCHAR(500) NULL,
  price_delta DECIMAL(14,2) NOT NULL DEFAULT 0,
  days_delta INT NOT NULL DEFAULT 0,
  customer_confirm_file_id BIGINT UNSIGNED NULL,
  customer_confirmed_by BIGINT UNSIGNED NULL,
  customer_confirmed_by_name VARCHAR(80) NULL,
  customer_confirmed_at DATETIME NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending_customer',
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_change_orders_no (change_no),
  KEY idx_change_orders_project (project_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS project_followups (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  follow_type VARCHAR(20) NOT NULL,
  due_date DATE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  done_at DATETIME NULL,
  generation_kwh DECIMAL(14,2) NULL,
  feedback VARCHAR(1000) NULL,
  operator_id BIGINT UNSIGNED NULL,
  operator_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_followup_project_type (project_id, follow_type),
  KEY idx_followup_due (due_date, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

ALTER TABLE project_construction_preparations
  ADD COLUMN committed_days INT NULL AFTER estimated_days,
  ADD COLUMN schedule_confirmed_by BIGINT UNSIGNED NULL AFTER captain_confirmed_at,
  ADD COLUMN schedule_confirmed_by_name VARCHAR(80) NULL AFTER schedule_confirmed_by,
  ADD COLUMN schedule_confirmed_at DATETIME NULL AFTER schedule_confirmed_by_name;

ALTER TABLE project_assembly_tasks
  ADD COLUMN factory_test_passed TINYINT NOT NULL DEFAULT 0 AFTER test_results,
  ADD COLUMN factory_tested_at DATETIME NULL AFTER factory_test_passed,
  ADD COLUMN factory_tested_by_name VARCHAR(80) NULL AFTER factory_tested_at;

ALTER TABLE contracts
  ADD COLUMN change_clause VARCHAR(2000) NULL AFTER company_stamp_file_id;

ALTER TABLE payment_plans
  ADD COLUMN paid_at DATETIME NULL AFTER status,
  ADD COLUMN confirmed_by BIGINT UNSIGNED NULL AFTER paid_at,
  ADD COLUMN confirmed_by_name VARCHAR(80) NULL AFTER confirmed_by,
  ADD COLUMN confirmed_at DATETIME NULL AFTER confirmed_by_name;

ALTER TABLE service_requests
  ADD COLUMN warranty_status VARCHAR(20) NOT NULL DEFAULT 'unknown' AFTER project_id,
  ADD COLUMN response_due_at DATETIME NULL AFTER priority,
  ADD COLUMN onsite_due_at DATETIME NULL AFTER response_due_at,
  ADD COLUMN first_response_at DATETIME NULL AFTER onsite_due_at,
  ADD COLUMN quote_required TINYINT NOT NULL DEFAULT 0 AFTER first_response_at,
  ADD COLUMN quote_amount DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER quote_required,
  ADD COLUMN quote_confirmed_at DATETIME NULL AFTER quote_amount,
  ADD COLUMN quote_confirmed_by_name VARCHAR(80) NULL AFTER quote_confirmed_at;
