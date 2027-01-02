-- 140: 商品上下架能力增强
-- 1) products.off_sale_reason：下架原因（下架时由管理员填写，审计追溯）
-- 2) product_sale_status_plans：上下架定时计划表（支持立即/定时两种执行模式）
--    - 立即模式：effective_at = NOW()，直接执行并落库
--    - 定时模式：effective_at 为未来时间，由每分钟 tick 任务扫描到期记录执行
-- 同一产品同一时刻只允许有一条 pending 计划（执行后立即清理，避免并发重复执行）

ALTER TABLE products
  ADD COLUMN off_sale_reason VARCHAR(200) NULL DEFAULT NULL
    COMMENT '下架原因（off_sale 时由管理员填写，审计追溯）'
    AFTER sale_status;

CREATE TABLE IF NOT EXISTS product_sale_status_plans (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id BIGINT UNSIGNED NOT NULL COMMENT '产品 ID',
  target_sale_status VARCHAR(20) NOT NULL COMMENT '目标在售状态：on_sale / off_sale',
  effective_at DATETIME NOT NULL COMMENT '计划生效时间（服务端时区）',
  reason VARCHAR(200) NULL DEFAULT NULL COMMENT '下架原因（仅 off_sale 有效）',
  status VARCHAR(20) NOT NULL DEFAULT 'pending' COMMENT 'pending / done / cancelled / failed',
  actor_id BIGINT UNSIGNED NULL DEFAULT NULL COMMENT '操作人 ID（admin）',
  actor_name VARCHAR(100) NULL DEFAULT NULL COMMENT '操作人姓名',
  executed_at DATETIME NULL DEFAULT NULL COMMENT '实际执行时间',
  error_message VARCHAR(500) NULL DEFAULT NULL COMMENT '执行失败原因',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_plans_pending (status, effective_at),
  KEY idx_plans_product (product_id, status),
  CONSTRAINT fk_plans_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品上下架定时计划表';
