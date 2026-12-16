-- 供应商账号：供应商角色账号绑定一个供应商，仅能维护自己供应产品的成本价（供应价）
-- users.supplier_id 仅对 role = 'supplier' 有效，其他角色为空

ALTER TABLE users
  ADD COLUMN supplier_id BIGINT UNSIGNED NULL AFTER store_id,
  ADD KEY idx_users_supplier (supplier_id);
