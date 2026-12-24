-- 客户档案全局化：不再与特定销售/门店绑定（列保留用于历史审计，新业务不再写入）
UPDATE customers SET owner_user_id = NULL WHERE owner_user_id IS NOT NULL;
UPDATE customers SET store_id = NULL WHERE store_id IS NOT NULL;
