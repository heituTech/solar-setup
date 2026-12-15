-- E2E 临时账号（验证后删除）
INSERT INTO users (username, password_hash, name, role, store_id, phone, email, status) VALUES
('e2e_stock_admin', '$2a$10$3nGJHmD6lXHq8J0urX2FzOADvoVnOkmX/nI1M6KIidfchCerseBwW', 'E2E Stock Admin', 'admin', NULL, '+855900009001', 'e2e_stock_admin@example.invalid', 'active'),
('e2e_stock_wh', '$2a$10$3nGJHmD6lXHq8J0urX2FzOADvoVnOkmX/nI1M6KIidfchCerseBwW', 'E2E Stock WH', 'warehouse', NULL, '+855900009002', 'e2e_stock_wh@example.invalid', 'active'),
('e2e_stock_clerk', '$2a$10$3nGJHmD6lXHq8J0urX2FzOADvoVnOkmX/nI1M6KIidfchCerseBwW', 'E2E Stock Clerk', 'store_clerk', 3, '+855900009003', 'e2e_stock_clerk@example.invalid', 'active');
SELECT id, username, role, store_id FROM users WHERE username LIKE 'e2e_stock_%';
