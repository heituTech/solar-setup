-- 服务的 unit 项取消：清空服务类产品历史单位值
UPDATE products SET unit = '' WHERE product_type = 'service' AND unit <> '';
