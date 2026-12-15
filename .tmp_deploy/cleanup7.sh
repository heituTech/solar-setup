#!/bin/bash
set -e
cd /opt/solar-erp
TS=$(date +%Y%m%d-%H%M%S)
sudo docker compose exec -T mysql sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction solar_erp' > "backups/db_before_cleanup_stock3_$TS.sql" 2>/dev/null
ls -la "backups/db_before_cleanup_stock3_$TS.sql"
bash /tmp/runsqlfile2.sh cleanup7.sql 2>&1 | tail -8
