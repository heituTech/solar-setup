#!/bin/bash
set -e
cd /opt/solar-erp
TS=$(date +%Y%m%d-%H%M%S)
mkdir -p backups

echo "=== 1. 备份 ==="
tar -czf "backups/src_before_stock_$TS.tar.gz" apps/backend/src apps/frontend/src
sudo docker compose exec -T mysql sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction solar_erp' > "backups/db_before_stock_$TS.sql" 2>/dev/null
ls -la "backups/src_before_stock_$TS.tar.gz" "backups/db_before_stock_$TS.sql"

echo "=== 2. 校验哈希 ==="
rm -rf /tmp/deploy3_check && mkdir -p /tmp/deploy3_check
tar -xf /tmp/deploy3.tar -C /tmp/deploy3_check
cd /tmp/deploy3_check
sha256sum -c /tmp/expected3.sha256
echo "HASH_CHECK_OK"

echo "=== 3. 应用 ==="
cd /opt/solar-erp
tar -xf /tmp/deploy3.tar
grep -c "product_not_stockable" apps/backend/src/inventory/service.js
grep -c "deductForSale" apps/backend/src/sales/service.js
grep -c "canStock" apps/frontend/src/views/inventory/InventoryView.vue

echo "=== 4. 重建 ==="
sudo docker compose build backend web 2>&1 | tail -4
sudo docker compose up -d 2>&1 | tail -3
sleep 12
sudo docker compose ps
curl -s -o /dev/null -w "health:%{http_code}\n" http://127.0.0.1:8080/pv/api/erp/health
