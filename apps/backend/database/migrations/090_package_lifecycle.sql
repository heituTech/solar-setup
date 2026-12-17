-- 套餐生命周期：模拟（draft）/ 在售（on_sale）/ 作废（void）
-- 1) 套餐不再由管理员统一维护：销售与店长可自建模拟套餐，默认仅创建者可见
-- 2) 上架为在售需店长审批；在售套餐进入公司主数据，全员可见
-- 3) 套餐价格由组件价格自动汇总，禁止人工维护

ALTER TABLE products
  ADD COLUMN package_status VARCHAR(20) NOT NULL DEFAULT 'draft' AFTER status,
  ADD COLUMN created_by BIGINT UNSIGNED NULL AFTER package_status,
  ADD COLUMN created_by_name VARCHAR(80) NULL AFTER created_by,
  ADD COLUMN store_id BIGINT UNSIGNED NULL AFTER created_by_name,
  ADD KEY idx_products_package_scope (package_status, created_by);

-- 存量套餐均视为已上架的公司主数据，避免升级后突然从列表消失
UPDATE products SET package_status = 'on_sale' WHERE product_type = 'package';

CREATE TABLE IF NOT EXISTS package_publish_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id BIGINT UNSIGNED NOT NULL,
  package_code VARCHAR(40) NOT NULL,
  package_name VARCHAR(160) NOT NULL,
  requested_by BIGINT UNSIGNED NOT NULL,
  requested_by_name VARCHAR(80) NULL,
  store_id BIGINT UNSIGNED NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending_manager',
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_by_name VARCHAR(80) NULL,
  reviewed_at DATETIME NULL,
  review_remark VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_pkg_request_product (product_id, status),
  KEY idx_pkg_request_store (store_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO approval_flows (flow_code, name, biz_type, approver_role, enabled, description) VALUES
  ('PACKAGE_PUBLISH', '套餐上架审批', 'package_publish', 'store_manager', 1, '销售提交套餐上架申请后由店长审批，通过后进入公司主数据');
