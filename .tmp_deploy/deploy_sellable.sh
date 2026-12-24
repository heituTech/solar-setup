#!/bin/bash
set -e
cd /opt/solar-erp

echo "=== 1) 备份数据库（容器内执行，不回显密码） ==="
TS=$(date +%Y%m%d-%H%M%S)
sudo mkdir -p /opt/solar-erp/backups
sudo docker exec solar-erp-mysql-1 sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" solar_erp' > /opt/solar-erp/backups/db_before_sellable_${TS}.sql
echo "备份完成: /opt/solar-erp/backups/db_before_sellable_${TS}.sql ($(wc -l < /opt/solar-erp/backups/db_before_sellable_${TS}.sql) 行)"

echo "=== 2) 解压部署包 ==="
sudo tar -xzf /tmp/deploy_sellable.tar.gz -C /opt/solar-erp --no-same-owner
echo "解压完成"

echo "=== 3) 重建 backend 与 web 镜像 ==="
sudo docker compose build backend web

echo "=== 4) 重启容器 ==="
sudo docker compose up -d

echo "=== 5) 等待健康检查 ==="
for i in $(seq 1 40); do
  sleep 3
  CODE=$(curl -s -o /dev/null -w "%{http_code}" https://www.heitu.tech/pv/api/erp/health 2>/dev/null || echo 000)
  echo "尝试 $i: HTTP $CODE"
  if [ "$CODE" = "200" ]; then
    echo "健康检查通过"
    break
  fi
done

echo "=== 6) 校验容器状态 ==="
sudo docker compose ps
echo "=== 部署完成 ==="
