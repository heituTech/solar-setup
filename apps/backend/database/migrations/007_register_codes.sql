-- 自助注册邮箱验证码
CREATE TABLE IF NOT EXISTS register_codes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  email VARCHAR(120) NOT NULL,
  code_hash VARCHAR(120) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  attempts INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_register_codes_email (email, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
