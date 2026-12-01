-- 角色权限：目录（页面 + 接口）与按角色的覆盖配置
-- 目录由后端启动时从路由表自动同步，role_permissions 只保存管理员调整过的差异

CREATE TABLE IF NOT EXISTS permissions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(180) NOT NULL,
  type VARCHAR(10) NOT NULL DEFAULT 'api',
  module VARCHAR(40) NOT NULL DEFAULT '',
  name VARCHAR(160) NOT NULL DEFAULT '',
  method VARCHAR(10) NULL,
  path VARCHAR(180) NULL,
  default_roles JSON NULL,
  sort INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_permissions_code (code),
  KEY idx_permissions_type (type),
  KEY idx_permissions_module (module)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS role_permissions (
  role VARCHAR(40) NOT NULL,
  permission_code VARCHAR(180) NOT NULL,
  allowed TINYINT NOT NULL DEFAULT 1,
  updated_by BIGINT UNSIGNED NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (role, permission_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
