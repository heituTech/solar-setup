-- 115: 提成规则策略（长期/临时优先级 + 启停）与定时任务执行日志
-- 业务口径：
--   1) commission_rule_policies 为门店级提成规则策略：
--      - long_term 长期规则：无生效起止限制，优先级较低，作为兜底；
--      - temporary 临时规则：必须配置 effective_start/effective_end（含当天），
--        生效期内优先级高于长期规则；过期后自动回退到启用中的长期规则，再回退 commission_rules 月度配置/系统默认。
--   2) scheduled_job_logs 为定时任务（通知清理、月度提成结算等）提供幂等执行键、执行状态、
--      结果摘要与错误信息，保证任务可追溯、失败可感知（调度器另发管理员站内+邮件告警）。

CREATE TABLE IF NOT EXISTS commission_rule_policies (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  store_id BIGINT UNSIGNED NOT NULL COMMENT '所属门店（管理员按门店维护，店长/店员仅可查看本门店）',
  name VARCHAR(120) NOT NULL COMMENT '规则名称，如 2026 旺季临时提成',
  rule_type VARCHAR(20) NOT NULL DEFAULT 'long_term' COMMENT 'long_term=长期规则; temporary=临时规则',
  effective_start DATE NULL COMMENT '临时规则生效日（含）',
  effective_end DATE NULL COMMENT '临时规则失效日（含）；NULL 表示不限',
  enabled TINYINT(1) NOT NULL DEFAULT 1 COMMENT '1=启用 0=停用',
  priority INT NOT NULL DEFAULT 100 COMMENT '同类型内数值越大越优先',
  mode VARCHAR(20) NOT NULL DEFAULT 'split' COMMENT 'split=比例拆分; fixed=固定线索奖励（沿用月度规则口径）',
  commission_rate DECIMAL(5,2) NULL COMMENT '订单提成总额 %',
  provider_share_pct DECIMAL(5,2) NULL COMMENT '线索提供人占提成总额 %',
  fixed_reward DECIMAL(14,2) NULL COMMENT '固定线索奖励金额（fixed 模式）',
  team_commission_rate DECIMAL(5,2) NULL COMMENT '团队提成池比例 %',
  owner_commission_rate DECIMAL(5,2) NULL COMMENT '商机归属人提成 %（V2）',
  lead_commission_rate DECIMAL(5,2) NULL COMMENT '线索归属人提成 %（V2）',
  manager_receipt_rate DECIMAL(5,2) NULL COMMENT '店长当月到账提成 %（V2）',
  remark VARCHAR(500) NULL,
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  updated_by BIGINT UNSIGNED NULL,
  updated_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_crp_store_enabled (store_id, enabled),
  KEY idx_crp_type_range (rule_type, effective_start, effective_end)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS scheduled_job_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  job_name VARCHAR(60) NOT NULL COMMENT 'notification_cleanup / monthly_commission 等',
  run_key VARCHAR(80) NOT NULL COMMENT '幂等键，如 notification_cleanup:2026-12-24、monthly_commission:2026-12',
  status VARCHAR(20) NOT NULL DEFAULT 'running' COMMENT 'running / success / failed',
  started_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at TIMESTAMP NULL,
  summary_json JSON NULL COMMENT '执行结果摘要（删除条数、门店/员工数、金额合计等）',
  error_message TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_sjl_job_runkey (job_name, run_key),
  KEY idx_sjl_started (started_at),
  KEY idx_sjl_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
