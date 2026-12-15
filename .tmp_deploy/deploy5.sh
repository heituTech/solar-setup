#!/bin/bash
set -e
cd /opt/solar-erp
rm -rf /tmp/deploy5_check && mkdir -p /tmp/deploy5_check
tar -xf /tmp/deploy5.tar -C /tmp/deploy5_check
cd /tmp/deploy5_check
sha256sum -c /tmp/expected5.sha256
echo "HASH_CHECK_OK"
cd /opt/solar-erp
tar -xf /tmp/deploy5.tar
grep -c "expandComponents" apps/backend/src/sales/service.js
sudo docker compose build backend 2>&1 | tail -2
sudo docker compose up -d backend 2>&1 | tail -2
sleep 12
curl -s -o /dev/null -w "health:%{http_code}\n" http://127.0.0.1:8080/pv/api/erp/health
