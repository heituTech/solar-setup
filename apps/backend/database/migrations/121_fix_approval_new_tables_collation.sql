-- 121: 修正 119 新增审批表的字符排序规则。
-- 现象：ownership_transfer_requests / project_create_requests 建表时仅声明 DEFAULT CHARSET=utf8mb4，
-- 在默认 collation 为 utf8mb4_0900_ai_ci 的 MySQL 8 实例上与既有表（utf8mb4_unicode_ci）
-- 参与审批中心 UNION ALL 字符串合并时报 ER_CANT_AGGREGATE_NCOLLATIONS。
-- 统一转换为全库一致的 utf8mb4_unicode_ci（与 112 等迁移保持一致）。
ALTER TABLE ownership_transfer_requests
  CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE project_create_requests
  CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
