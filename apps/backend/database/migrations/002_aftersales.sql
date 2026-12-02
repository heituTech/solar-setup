-- 售后服务域（对应 SAP CS：服务请求 → 工单 → 上门 → 质保索赔 → 回访）

-- 服务请求：客户报修 / 保养 / 咨询 / 投诉的入口
CREATE TABLE IF NOT EXISTS service_requests (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  request_no VARCHAR(40) NOT NULL UNIQUE,
  store_id BIGINT NOT NULL,
  customer_id BIGINT NULL,
  customer_name VARCHAR(80) NULL,
  customer_phone VARCHAR(30) NULL,
  project_id BIGINT NULL,
  source VARCHAR(20) NOT NULL DEFAULT 'phone',
  category VARCHAR(20) NOT NULL DEFAULT 'repair',
  priority VARCHAR(10) NOT NULL DEFAULT 'normal',
  title VARCHAR(120) NULL,
  description TEXT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  assigned_to BIGINT NULL,
  assigned_to_name VARCHAR(80) NULL,
  assigned_at DATETIME NULL,
  resolved_at DATETIME NULL,
  closed_at DATETIME NULL,
  created_by BIGINT NULL,
  created_by_name VARCHAR(80) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_req_store (store_id),
  KEY idx_req_status (status),
  KEY idx_req_project (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 服务工单：派工上门执行
CREATE TABLE IF NOT EXISTS service_orders (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  order_no VARCHAR(40) NOT NULL UNIQUE,
  request_id BIGINT NULL,
  project_id BIGINT NULL,
  customer_id BIGINT NULL,
  store_id BIGINT NOT NULL,
  type VARCHAR(20) NOT NULL DEFAULT 'repair',
  engineer_id BIGINT NULL,
  engineer_name VARCHAR(80) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'created',
  scheduled_at DATETIME NULL,
  started_at DATETIME NULL,
  completed_at DATETIME NULL,
  labor_cost DECIMAL(12,2) NOT NULL DEFAULT 0,
  material_cost DECIMAL(12,2) NOT NULL DEFAULT 0,
  total_cost DECIMAL(12,2) NOT NULL DEFAULT 0,
  description TEXT NULL,
  solution TEXT NULL,
  created_by BIGINT NULL,
  created_by_name VARCHAR(80) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_order_store (store_id),
  KEY idx_order_status (status),
  KEY idx_order_request (request_id),
  KEY idx_order_project (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 上门记录：一次工单可多次上门
CREATE TABLE IF NOT EXISTS service_visits (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT NOT NULL,
  engineer_id BIGINT NULL,
  engineer_name VARCHAR(80) NULL,
  arrived_at DATETIME NULL,
  left_at DATETIME NULL,
  result VARCHAR(20) NOT NULL DEFAULT 'pending',
  note TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_visit_order (order_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 质保索赔：基于项目 5 年质保发起
CREATE TABLE IF NOT EXISTS warranty_claims (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  claim_no VARCHAR(40) NOT NULL UNIQUE,
  store_id BIGINT NOT NULL,
  project_id BIGINT NOT NULL,
  warranty_id BIGINT NULL,
  request_id BIGINT NULL,
  service_order_id BIGINT NULL,
  issue_type VARCHAR(40) NULL,
  description TEXT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'submitted',
  claim_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  approved_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  reviewer_id BIGINT NULL,
  reviewer_name VARCHAR(80) NULL,
  reviewed_at DATETIME NULL,
  review_note VARCHAR(255) NULL,
  created_by BIGINT NULL,
  created_by_name VARCHAR(80) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_claim_store (store_id),
  KEY idx_claim_status (status),
  KEY idx_claim_project (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 客户回访 / 满意度
CREATE TABLE IF NOT EXISTS service_feedback (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  store_id BIGINT NOT NULL,
  order_id BIGINT NULL,
  request_id BIGINT NULL,
  project_id BIGINT NULL,
  customer_name VARCHAR(80) NULL,
  score TINYINT NOT NULL DEFAULT 5,
  tags VARCHAR(255) NULL,
  comment TEXT NULL,
  channel VARCHAR(20) NOT NULL DEFAULT 'phone',
  created_by BIGINT NULL,
  created_by_name VARCHAR(80) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_feedback_store (store_id),
  KEY idx_feedback_project (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
