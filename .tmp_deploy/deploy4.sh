#!/bin/bash
set -e
cd /opt/solar-erp
rm -rf /tmp/deploy4_check && mkdir -p /tmp/deploy4_check
tar -xf /tmp/deploy4.tar -C /tmp/deploy4_check
cd /tmp/deploy4_check
sha256sum -c /tmp/expected4.sha256
echo "HASH_CHECK_OK"
cd /opt/solar-erp
tar -xf /tmp/deploy4.tar
grep -c "product_not_stockable" apps/backend/src/inventory/service.js
grep -c "product_type === 'material'" apps/frontend/src/views/inventory/InventoryView.vue
sudo docker compose build backend web 2>&1 | tail -2
sudo docker compose up -d 2>&1 | tail -3
sleep 12
curl -s -o /dev/null -w "health:%{http_code}\n" http://127.0.0.1:8080/pv/api/erp/health
