-- 113: 商机维度提成结算（v2）
-- 业务口径：
--   1) 一个商机(prospect)可关联 1 个项目订单(project) + N 个零售订单(retail)，
--      prospect_order_links 为权威映射：订单唯一归属一个商机；每个商机最多 1 个 project 订单（数据库约束）。
--   2) 商机归属人(prospects.owner_user_id)与线索归属人(leads.provider_user_id，即创建/跟进/提供统一角色，
--      线索转化为商机后才有资格领取)按同一「有效合计金额」分别以独立比例计提，互不拆分、互不影响。
--   3) 店长个人提成 = 门店当月「已确认收款」实际到账总额 × manager_receipt_rate（默认 2.5%）。
--   4) 结算快照按版本永久保留：规则比例后续修改只影响新结算，历史快照保留当时的规则与计算日志。

-- ---------------------------------------------------------------------------
-- 1. 提成规则新增三个可配置比例（按门店 + 月份，缺省值与既定口径一致）
-- ---------------------------------------------------------------------------
ALTER TABLE commission_rules
  ADD COLUMN owner_commission_rate DECIMAL(5,2) NOT NULL DEFAULT 2.10 AFTER team_commission_rate,
  ADD COLUMN lead_commission_rate DECIMAL(5,2) NOT NULL DEFAULT 0.40 AFTER owner_commission_rate,
  ADD COLUMN manager_receipt_rate DECIMAL(5,2) NOT NULL DEFAULT 2.50 AFTER lead_commission_rate;

-- ---------------------------------------------------------------------------
-- 2. 商机 ↔ 订单 一对多权威映射
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS prospect_order_links (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  prospect_id BIGINT UNSIGNED NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  order_kind VARCHAR(20) NOT NULL DEFAULT 'retail' COMMENT 'project=项目订单, retail=零售订单',
  store_id BIGINT UNSIGNED NULL,
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_pol_order (order_id),
  KEY idx_pol_prospect (prospect_id),
  KEY idx_pol_prospect_kind (prospect_id, order_kind),
  KEY idx_pol_store (store_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 数据库层保证「每个商机最多 1 个项目订单」：仅 project 行把 prospect_id 写入生成列并加唯一键
ALTER TABLE prospect_order_links
  ADD COLUMN project_prospect_id BIGINT UNSIGNED
    GENERATED ALWAYS AS (CASE WHEN order_kind = 'project' THEN prospect_id ELSE NULL END) STORED,
  ADD UNIQUE KEY uk_pol_one_project (project_prospect_id);

-- ---------------------------------------------------------------------------
-- 3. 存量数据回填映射（幂等：INSERT IGNORE + 已映射订单排除）
-- ---------------------------------------------------------------------------
-- 3.1 项目订单：projects.prospect_id + projects.sales_order_id
INSERT IGNORE INTO prospect_order_links (prospect_id, order_id, order_kind, store_id, created_at)
SELECT p.prospect_id, p.sales_order_id, 'project', p.store_id, NOW()
FROM projects p
WHERE p.prospect_id IS NOT NULL AND p.sales_order_id IS NOT NULL;

-- 3.2 零售订单：sales_orders.prospect_id（排除已作为项目订单映射的订单，避免唯一键冲突）
INSERT IGNORE INTO prospect_order_links (prospect_id, order_id, order_kind, store_id, created_at)
SELECT so.prospect_id, so.id, 'retail', so.store_id, NOW()
FROM sales_orders so
WHERE so.prospect_id IS NOT NULL
  AND so.id NOT IN (SELECT order_id FROM (SELECT order_id FROM prospect_order_links) AS existing_links);

-- ---------------------------------------------------------------------------
-- 4. 商机提成结算快照（版本化、不可变；重算生成新版本，旧版本置 superseded 保留）
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS prospect_commission_settlements (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  prospect_id BIGINT UNSIGNED NOT NULL,
  prospect_no VARCHAR(40) NULL,
  store_id BIGINT UNSIGNED NOT NULL,
  rule_month CHAR(7) NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  status VARCHAR(20) NOT NULL DEFAULT 'active' COMMENT 'active=当前版本, superseded=被重算替代的历史版本',
  owner_user_id BIGINT UNSIGNED NULL,
  owner_user_name VARCHAR(80) NULL,
  lead_id BIGINT UNSIGNED NULL,
  lead_user_id BIGINT UNSIGNED NULL,
  lead_user_name VARCHAR(80) NULL,
  order_count INT NOT NULL DEFAULT 0,
  project_order_count INT NOT NULL DEFAULT 0,
  retail_order_count INT NOT NULL DEFAULT 0,
  gross_amount DECIMAL(14,2) NOT NULL DEFAULT 0 COMMENT '有效订单金额合计（排除取消/草稿/退款部分）',
  excluded_amount DECIMAL(14,2) NOT NULL DEFAULT 0 COMMENT '被排除的订单/退款金额（审计用）',
  owner_rate DECIMAL(5,2) NOT NULL DEFAULT 0,
  lead_rate DECIMAL(5,2) NOT NULL DEFAULT 0,
  owner_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  lead_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  order_snapshot_json JSON NULL COMMENT '每单 id/单号/类型/状态/总额/退款/计入额/排除原因',
  rule_snapshot_json JSON NULL COMMENT '结算时使用的规则版本与全部比例参数',
  calc_log_json JSON NULL COMMENT '分步计算日志：输入参数、中间值、最终结果',
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_pcs_prospect_month_version (prospect_id, rule_month, version),
  KEY idx_pcs_month_store (rule_month, store_id, status),
  KEY idx_pcs_owner (owner_user_id),
  KEY idx_pcs_lead (lead_user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- 5. 店长月度到账提成快照（按门店 + 月份 + 店长，版本化保留）
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS manager_commission_snapshots (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  store_id BIGINT UNSIGNED NOT NULL,
  rule_month CHAR(7) NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  manager_user_id BIGINT UNSIGNED NULL,
  manager_user_name VARCHAR(80) NULL,
  receipt_count INT NOT NULL DEFAULT 0,
  receipt_total DECIMAL(14,2) NOT NULL DEFAULT 0 COMMENT '当月已确认收款实际到账总额',
  refund_total DECIMAL(14,2) NOT NULL DEFAULT 0 COMMENT '当月已完成退款总额（仅审计列示，不冲减到账口径）',
  rate DECIMAL(5,2) NOT NULL DEFAULT 2.50,
  commission_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  receipt_snapshot_json JSON NULL,
  rule_snapshot_json JSON NULL,
  calc_log_json JSON NULL,
  created_by BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_mcs_store_month_manager_version (store_id, rule_month, manager_user_id, version),
  KEY idx_mcs_month (rule_month, status),
  KEY idx_mcs_manager (manager_user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- 6. 提成计算批次审计日志（月度批量重算/单笔结算均留痕）
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS commission_calc_runs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  run_type VARCHAR(30) NOT NULL COMMENT 'prospect_single / month_batch / manager_single',
  rule_month CHAR(7) NOT NULL,
  store_id BIGINT UNSIGNED NULL,
  actor_id BIGINT UNSIGNED NULL,
  actor_name VARCHAR(80) NULL,
  input_json JSON NULL,
  result_json JSON NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'success',
  error TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_ccr_month (rule_month),
  KEY idx_ccr_store (store_id),
  KEY idx_ccr_type (run_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
