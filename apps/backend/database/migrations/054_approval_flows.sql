-- 审批流配置：按业务类型维护审批角色与启停状态（仅系统管理员可维护）
CREATE TABLE IF NOT EXISTS approval_flows (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  flow_code VARCHAR(40) NOT NULL,
  name VARCHAR(80) NOT NULL,
  biz_type VARCHAR(40) NOT NULL,
  approver_role ENUM('store_manager','admin') NOT NULL DEFAULT 'store_manager',
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  description VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_flow_code (flow_code),
  UNIQUE KEY uk_flow_biz_type (biz_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO approval_flows (flow_code, name, biz_type, approver_role, enabled, description) VALUES
  ('CUSTOMER_DELETE', '客户删除审批', 'customer_delete', 'store_manager', 1, '店长初审通过后转系统管理员终审，终审通过后删除客户'),
  ('CUSTOMER_LEVEL', '客户分级变更审批', 'customer_level', 'store_manager', 1, '店员修改客户分级后由店长审批'),
  ('CUSTOMER_OWNER', '客户所属销售变更审批', 'customer_owner', 'admin', 1, '客户所属销售变更由系统管理员审批'),
  ('QUOTE', '报价审批', 'quote', 'store_manager', 1, '项目报价提交后由店长审批'),
  ('MATERIAL_ISSUE', '领料审批', 'material_issue', 'store_manager', 1, '领料申请提交后由店长审批');
