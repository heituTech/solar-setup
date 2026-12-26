-- 124: 销售指标与绩效改进闭环（spec: sales-target-performance Tasks 1-5）
-- 内容：
--   1) staff_monthly_targets 增加美元个人销售金额指标（默认 3000）、考核模式、新人/豁免、汇总与奖励标记、来源/沿用月份；
--   2) store_monthly_targets 增加 amount_target_mode（rollup/legacy_manual），存量行标记 legacy_manual 保留旧手工口径；
--   3) 新建 staff_target_change_requests（店长发起、admin 审批的个人指标/考核配置变更单）；
--   4) 新建 sales_performance_cases / sales_performance_case_events（连续未达标案例与时间线）；
--   5) approval_flows 幂等写入 staff_target_change（STAFF_TARGET_CHANGE，admin 审批）；
--   6) ownership_transfer_requests.object_type 扩展 order（保留原注释语义）；
--   7) 补充订单/项目负责人与绩效案例查询索引。
-- 约束：只新增字段/表/索引/种子数据，不删除、不重命名既有字段，历史数据保留。

-- ---------------------------------------------------------------------------
-- 1. 店员月度目标：个人销售金额指标 + 新人/豁免配置 + 来源
-- ---------------------------------------------------------------------------
ALTER TABLE staff_monthly_targets
  ADD COLUMN sales_amount_target DECIMAL(14,2) NOT NULL DEFAULT 3000.00
    COMMENT '个人销售金额指标(USD)，系统默认 3000.00' AFTER valid_lead_target,
  ADD COLUMN assessment_mode ENUM('standard','newcomer','exempt') NOT NULL DEFAULT 'standard'
    COMMENT '考核模式：standard=标准, newcomer=新人, exempt=豁免' AFTER sales_amount_target,
  ADD COLUMN newcomer_since DATE NULL
    COMMENT '新人开始日期（手动标记）' AFTER assessment_mode,
  ADD COLUMN exemption_reason VARCHAR(255) NULL
    COMMENT '豁免原因' AFTER newcomer_since,
  ADD COLUMN exemption_start_month CHAR(7) NULL
    COMMENT '豁免开始月份 YYYY-MM' AFTER exemption_reason,
  ADD COLUMN exemption_end_month CHAR(7) NULL
    COMMENT '豁免结束月份 YYYY-MM；NULL 表示长期有效' AFTER exemption_start_month,
  ADD COLUMN exempt_from_reward TINYINT(1) NOT NULL DEFAULT 1
    COMMENT '豁免月是否排除绩效奖励资格：1=不参与绩效奖励/未达标惩罚' AFTER exemption_end_month,
  ADD COLUMN include_in_store_total TINYINT(1) NOT NULL DEFAULT 1
    COMMENT '是否纳入门店销售金额指标 rollup 汇总' AFTER exempt_from_reward,
  ADD COLUMN target_source VARCHAR(20) NOT NULL DEFAULT 'manual'
    COMMENT '指标来源：manual=本月显式设置, carried_forward=沿用历史月份, default=系统默认' AFTER include_in_store_total,
  ADD COLUMN carried_from_month CHAR(7) NULL
    COMMENT '沿用来源月份 YYYY-MM（target_source=carried_forward 时）' AFTER target_source,
  ADD KEY idx_smt_user_month (user_id, target_month);

-- ---------------------------------------------------------------------------
-- 2. 门店月度目标：金额目标模式（新月份默认 rollup；存量行保留 legacy_manual）
-- ---------------------------------------------------------------------------
ALTER TABLE store_monthly_targets
  ADD COLUMN amount_target_mode ENUM('rollup','legacy_manual') NOT NULL DEFAULT 'rollup'
    COMMENT '销售金额目标口径：rollup=纳入汇总店员生效个人指标之和（不乘季节系数）；legacy_manual=旧手工 deal_amount_target*season_coefficient'
    AFTER deal_amount_target;

-- 存量门店目标全部保留旧手工口径与原金额，不被 rollup 默认值改变
UPDATE store_monthly_targets SET amount_target_mode = 'legacy_manual';

-- ---------------------------------------------------------------------------
-- 3. 个人指标/考核配置变更申请（店长发起 → 管理员审批；申请行即审批中心业务单）
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS staff_target_change_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  store_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL COMMENT '被调整指标的店员',
  target_month CHAR(7) NOT NULL,
  change_type VARCHAR(40) NOT NULL DEFAULT 'update'
    COMMENT '变更类型：create/update/assessment/exemption/carry_forward',
  proposed_json JSON NOT NULL COMMENT '拟应用到 staff_monthly_targets 的完整字段快照',
  before_json JSON NULL COMMENT '提交前正式指标行快照',
  reason VARCHAR(500) NULL COMMENT '变更原因',
  status ENUM('pending_admin','approved','rejected') NOT NULL DEFAULT 'pending_admin',
  requested_by BIGINT UNSIGNED NOT NULL,
  requested_by_name VARCHAR(80) NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_by_name VARCHAR(80) NULL,
  reviewed_at DATETIME NULL,
  review_remark VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_stcr_store_month (store_id, target_month, status),
  KEY idx_stcr_user_month (user_id, target_month, status),
  KEY idx_stcr_status (status),
  KEY idx_stcr_requester (requested_by, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='店长发起的店员个人指标/新人/豁免变更审批单';

-- ---------------------------------------------------------------------------
-- 4. 销售绩效改进案例（个人 / 门店）
--    注：MySQL 不支持条件唯一索引，同一 scope+store+user 的 active 案例由服务层查询保证唯一。
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sales_performance_cases (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  scope ENUM('personal','store') NOT NULL DEFAULT 'personal'
    COMMENT 'personal=店员个人案例；store=门店/店长案例',
  store_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NULL
    COMMENT 'personal：被考核店员；store：对门店指标负责的 active store_manager',
  responsible_name VARCHAR(80) NULL COMMENT '责任人姓名快照',
  target_month CHAR(7) NOT NULL COMMENT '案例首次评估月份（起始月）YYYY-MM',
  start_month CHAR(7) NOT NULL COMMENT '连续未达标起始月份 YYYY-MM',
  last_evaluated_month CHAR(7) NULL COMMENT '最近一次幂等评估月份 YYYY-MM',
  consecutive_miss_count INT NOT NULL DEFAULT 0 COMMENT '当前连续未达标月数（豁免月不增不清）',
  stage ENUM('warning','review','assistance','recovery_ready','closed') NOT NULL DEFAULT 'warning'
    COMMENT 'warning=连续1月预警复盘；review=连续2月降级评估；assistance=连续3月帮扶；recovery_ready=帮扶无效可回收；closed=关闭',
  status ENUM('active','closed') NOT NULL DEFAULT 'active',
  reward_eligible TINYINT(1) NULL COMMENT '最近一次评估的绩效奖励资格：1达标 0未达标 NULL豁免/未评估',
  last_event_at DATETIME NULL COMMENT '最近业务事件时间',
  closed_by BIGINT UNSIGNED NULL,
  closed_by_name VARCHAR(80) NULL,
  closed_at DATETIME NULL,
  close_reason VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_spc_store_status (store_id, status, scope),
  KEY idx_spc_user_status (user_id, status),
  KEY idx_spc_scope_store_user (scope, store_id, user_id, status),
  KEY idx_spc_start_month (start_month),
  KEY idx_spc_last_eval (last_evaluated_month)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='销售个人/门店连续未达标绩效改进案例';

-- ---------------------------------------------------------------------------
-- 5. 绩效案例业务事件时间线
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sales_performance_case_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  case_id BIGINT UNSIGNED NOT NULL,
  store_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  event_month CHAR(7) NULL COMMENT '事件关联考核月份 YYYY-MM',
  event_type VARCHAR(40) NOT NULL
    COMMENT 'monthly_evaluation/review/coaching/note/assistance_failed/recover/close/auto_close/exempt_neutral',
  stage_from VARCHAR(40) NULL,
  stage_to VARCHAR(40) NULL,
  content VARCHAR(1000) NULL,
  metadata_json JSON NULL COMMENT '结构化附据（评估数值、回收对象/审批单等）',
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_spce_case (case_id, event_month, event_type),
  KEY idx_spce_store_month (store_id, event_month),
  KEY idx_spce_type (event_type),
  KEY idx_spce_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='绩效案例复盘/评估/帮扶/回收时间线事件';

-- ---------------------------------------------------------------------------
-- 6. 审批流种子：个人指标/考核配置变更 → 系统管理员审批（幂等）
-- ---------------------------------------------------------------------------
INSERT IGNORE INTO approval_flows (flow_code, name, biz_type, approver_role, enabled, description) VALUES
  ('STAFF_TARGET_CHANGE', '个人指标与考核配置变更审批', 'staff_target_change', 'admin', 1,
   '店长发起的店员销售金额指标、新人指标、考核模式与豁免配置变更，须系统管理员审批通过后才写入正式指标');

-- ---------------------------------------------------------------------------
-- 7. 移交申请对象类型扩展：lead/prospect/order（保留原注释并补充 order 语义）
-- ---------------------------------------------------------------------------
ALTER TABLE ownership_transfer_requests
  MODIFY COLUMN object_type ENUM('lead','prospect','order') NOT NULL
  COMMENT '移交对象类型：lead=线索, prospect=商机, order=销售订单（绩效回收）';

-- ---------------------------------------------------------------------------
-- 8. 回收/绩效查询必要索引（幂等：仅新增，不修改既有索引）
-- ---------------------------------------------------------------------------
ALTER TABLE sales_orders
  ADD KEY idx_so_store_creator_status (store_id, created_by, status);

ALTER TABLE projects
  ADD KEY idx_projects_sales_user (sales_user_id);
