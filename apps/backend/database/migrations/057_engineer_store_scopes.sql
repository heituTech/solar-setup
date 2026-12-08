-- 电气/结构工程师跨门店资源池：账号可关联多个服务门店
CREATE TABLE IF NOT EXISTS user_stores (
  user_id BIGINT UNSIGNED NOT NULL,
  store_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, store_id),
  KEY idx_user_stores_store (store_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 回填：工程师账号原主门店
INSERT IGNORE INTO user_stores (user_id, store_id)
SELECT id, store_id FROM users
WHERE role IN ('electrical_engineer', 'structural_engineer') AND store_id IS NOT NULL;

-- 回填：历史项目已指派勘测员的门店
INSERT IGNORE INTO user_stores (user_id, store_id)
SELECT DISTINCT surveyor_id, store_id FROM projects
WHERE surveyor_id IS NOT NULL;
