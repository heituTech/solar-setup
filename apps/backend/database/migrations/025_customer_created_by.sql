-- 客户档案记录创建人（店员仅可查看本人创建客户的完整信息）
ALTER TABLE customers
  ADD COLUMN created_by BIGINT UNSIGNED NULL AFTER owner_user_id,
  ADD COLUMN created_by_name VARCHAR(80) NULL AFTER created_by;

UPDATE customers c
LEFT JOIN users u ON u.id = c.owner_user_id
SET c.created_by = c.owner_user_id,
    c.created_by_name = u.name
WHERE c.created_by IS NULL;
