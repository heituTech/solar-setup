-- 业务编码序号校准
-- 种子数据使用固定编码（PRD0001/ST0001/SUP0001/ENG0001/CRW0001/CUS0001）写入，
-- 但 sys_sequences 未同步，导致后续通过界面新增时 nextCode 从 0001 重新开始并触发唯一键冲突。
-- 这里按各表已有编码的最大数字后缀校准序号，保证新增编码连续可用。

INSERT INTO sys_sequences (name, period, seq_value)
SELECT 'store', 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) FROM stores
ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value));

INSERT INTO sys_sequences (name, period, seq_value)
SELECT 'product', 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) FROM products
ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value));

INSERT INTO sys_sequences (name, period, seq_value)
SELECT 'supplier', 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) FROM suppliers
ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value));

INSERT INTO sys_sequences (name, period, seq_value)
SELECT 'engineer', 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) FROM engineers
ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value));

INSERT INTO sys_sequences (name, period, seq_value)
SELECT 'crew', 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) FROM crews
ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value));

INSERT INTO sys_sequences (name, period, seq_value)
SELECT 'customer', 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) FROM customers
ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value));
