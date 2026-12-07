-- 分级名称三语 + 客户所属销售 + 分级/销售变更审批

-- 1. 分级名称增加高棉语
ALTER TABLE customer_levels
  ADD COLUMN name_km VARCHAR(120) NULL AFTER name_en;

UPDATE customer_levels SET name_km = 'កម្រិត A - អតិថិជនសំខាន់តម្លៃខ្ពស់' WHERE code = 'LV0001';
UPDATE customer_levels SET name_km = 'កម្រិត B - អតិថិជនគុណភាពស្តង់ដារ' WHERE code = 'LV0002';
UPDATE customer_levels SET name_km = 'កម្រិត C - អតិថិជនសក្តានុពល' WHERE code = 'LV0003';
UPDATE customer_levels SET name_km = 'កម្រិត D - អតិថិជនតម្លៃទាប/ហានិភ័យ' WHERE code = 'LV0004';

-- 2. 客户所属销售名称冗余
ALTER TABLE customers
  ADD COLUMN owner_user_name VARCHAR(80) NULL AFTER owner_user_id;

UPDATE customers c
LEFT JOIN users u ON u.id = c.owner_user_id
SET c.owner_user_name = u.name
WHERE c.owner_user_name IS NULL;

-- 3. 店员变更客户分级 → 店长审批
CREATE TABLE IF NOT EXISTS customer_level_change_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  customer_id BIGINT UNSIGNED NOT NULL,
  customer_code VARCHAR(40) NULL,
  customer_name VARCHAR(120) NOT NULL,
  store_id BIGINT UNSIGNED NULL,
  old_level_id BIGINT UNSIGNED NULL,
  old_level_name VARCHAR(80) NULL,
  new_level_id BIGINT UNSIGNED NULL,
  new_level_name VARCHAR(80) NULL,
  requested_by BIGINT UNSIGNED NOT NULL,
  requested_by_name VARCHAR(80) NULL,
  status ENUM('pending_manager','approved','rejected') NOT NULL DEFAULT 'pending_manager',
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_by_name VARCHAR(80) NULL,
  reviewed_at DATETIME NULL,
  review_remark VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_level_change_customer (customer_id),
  KEY idx_level_change_status_store (status, store_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 4. 店长变更所属销售 → 管理员审批
CREATE TABLE IF NOT EXISTS customer_owner_change_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  customer_id BIGINT UNSIGNED NOT NULL,
  customer_code VARCHAR(40) NULL,
  customer_name VARCHAR(120) NOT NULL,
  store_id BIGINT UNSIGNED NULL,
  old_owner_id BIGINT UNSIGNED NULL,
  old_owner_name VARCHAR(80) NULL,
  new_owner_id BIGINT UNSIGNED NOT NULL,
  new_owner_name VARCHAR(80) NULL,
  requested_by BIGINT UNSIGNED NOT NULL,
  requested_by_name VARCHAR(80) NULL,
  status ENUM('pending_admin','approved','rejected') NOT NULL DEFAULT 'pending_admin',
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_by_name VARCHAR(80) NULL,
  reviewed_at DATETIME NULL,
  review_remark VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_owner_change_customer (customer_id),
  KEY idx_owner_change_status_store (status, store_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
