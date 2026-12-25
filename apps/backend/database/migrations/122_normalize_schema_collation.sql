-- 122: 统一迁移 113-116 新建表的排序规则为 utf8mb4_unicode_ci（全库基线）。
-- 背景：这些 CREATE TABLE 未显式声明 COLLATE，在默认 collation=utf8mb4_0900_ai_ci 的
-- MySQL 8 实例上建成 0900 排序规则；审批中心 UNION ALL 合并 prospect_loss_requests 等表的
-- 字符串列时触发 ER_CANT_AGGREGATE_NCOLLATIONS。统一转换不改变字符集与数据。
ALTER TABLE aftersales_sla_rules CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE aftersales_ticket_tasks CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE aftersales_tickets CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE commission_calc_runs CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE commission_rule_policies CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE manager_commission_snapshots CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE prospect_commission_settlements CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE prospect_loss_requests CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE prospect_order_links CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE scheduled_job_logs CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
