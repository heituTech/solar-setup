-- 116: 轻量售后切片 —— 售后工单 + 工单任务 + SLA 规则
-- 与既有 service_requests / service_orders 互不影响，供跨部门（工程师/队长/店长/管理员）协同。

-- SLA 规则：按优先级固定四档（紧急/高/普通/低）
CREATE TABLE IF NOT EXISTS aftersales_sla_rules (
  id TINYINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  priority VARCHAR(16) NOT NULL UNIQUE COMMENT 'low/normal/high/urgent',
  name VARCHAR(64) NOT NULL,
  response_minutes INT NOT NULL COMMENT '首次响应 SLA（分钟）',
  resolve_minutes INT NOT NULL COMMENT '解决 SLA（分钟）',
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO aftersales_sla_rules (id, priority, name, response_minutes, resolve_minutes, enabled) VALUES
  (1, 'urgent', '紧急', 30, 1440, 1),
  (2, 'high',   '高',   120, 2880, 1),
  (3, 'normal', '普通', 240, 4320, 1),
  (4, 'low',    '低',   480, 7200, 1);

-- 售后工单：可绑定销售订单，也可直接绑定门店；owner 为门店店长
CREATE TABLE IF NOT EXISTS aftersales_tickets (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  ticket_no VARCHAR(40) NOT NULL UNIQUE,
  title VARCHAR(200) NOT NULL,
  description TEXT NULL,
  category VARCHAR(64) NULL,
  priority VARCHAR(16) NOT NULL DEFAULT 'normal' COMMENT 'low/normal/high/urgent',
  status VARCHAR(20) NOT NULL DEFAULT 'open' COMMENT 'open/in_progress/resolved/closed',
  store_id BIGINT UNSIGNED NOT NULL,
  sales_order_id BIGINT UNSIGNED NULL,
  order_no VARCHAR(40) NULL COMMENT '创建时订单号快照',
  customer_name VARCHAR(120) NULL,
  customer_phone VARCHAR(40) NULL,
  owner_user_id BIGINT UNSIGNED NULL COMMENT '= 门店店长',
  owner_name VARCHAR(120) NULL,
  creator_user_id BIGINT UNSIGNED NULL,
  creator_name VARCHAR(120) NULL,
  sla_rule_id TINYINT UNSIGNED NULL,
  response_due_at TIMESTAMP NULL,
  resolve_due_at TIMESTAMP NULL,
  first_responded_at TIMESTAMP NULL,
  resolved_at TIMESTAMP NULL,
  closed_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_at_store (store_id),
  KEY idx_at_status (status),
  KEY idx_at_owner (owner_user_id),
  KEY idx_at_sales_order (sales_order_id),
  KEY idx_at_store_status (store_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 工单任务：工单下的具体执行项，可指派给任意 active 用户
CREATE TABLE IF NOT EXISTS aftersales_ticket_tasks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  ticket_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'todo' COMMENT 'todo/doing/done/cancelled',
  assignee_user_id BIGINT UNSIGNED NULL,
  assignee_name VARCHAR(120) NULL,
  due_at TIMESTAMP NULL,
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(120) NULL,
  completed_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_att_ticket (ticket_id),
  KEY idx_att_assignee (assignee_user_id),
  KEY idx_att_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
