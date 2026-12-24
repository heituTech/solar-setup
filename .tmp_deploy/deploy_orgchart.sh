#!/bin/bash
set -e
cd /opt/solar-erp
echo "=== 1) 备份数据库 ==="
TS=$(date +%Y%m%d-%H%M%S)
sudo mkdir -p /opt/solar-erp/backups
sudo docker exec solar-erp-mysql-1 sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" solar_erp' > /opt/solar-erp/backups/db_before_orgchart_${TS}.sql
echo "备份完成: ${TS}"

echo "=== 2) 解压部署包 ==="
sudo tar -xzf /tmp/deploy_orgchart.tar.gz -C /opt/solar-erp --no-same-owner

echo "=== 3) 重建 backend 与 web 镜像 ==="
sudo docker compose build backend web

echo "=== 4) 重启容器 ==="
sudo docker compose up -d

echo "=== 5) 等待健康检查 ==="
for i in $(seq 1 40); do
  sleep 3
  CODE=$(curl -s -o /dev/null -w "%{http_code}" https://www.heitu.tech/pv/api/erp/health 2>/dev/null || echo 000)
  echo "尝试 $i: HTTP $CODE"
  if [ "$CODE" = "200" ]; then echo "健康检查通过"; break; fi
done

echo "=== 6) 容器状态 ==="
sudo docker compose ps
echo "=== 部署完成 ==="
