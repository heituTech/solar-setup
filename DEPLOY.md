# 光伏工程 ERP 生产部署手册

> 适用版本：模块化单体（`apps/backend` Egg.js + `apps/frontend` Vue3）+ Docker Compose。
> 当用户要求「发布到生产环境 / 上线」时，按本文流程执行，不要跳步。

## 0. 生产环境概况

| 项目 | 值 |
|---|---|
| 服务器 | `120.24.206.32`（阿里云，Alibaba Cloud Linux 3） |
| SSH 用户 | `trae`（使用 `~/.ssh/solar_setup_ed25519` 私钥；私钥与密码**禁止写入仓库**） |
| 部署目录 | `/opt/solar-erp`（生产唯一运行系统） |
| 对外地址 | `https://www.heitu.tech/erp/`（根路径 `/` 自动跳转，HTTP 自动跳 HTTPS） |
| 运行方式 | Docker Compose：`mysql` + `backend` + `web` 三容器 |
| 旧系统 | 已下线：服务 `stop + disable`，`/pv/` 与旧接口统一 301 到 `/erp/`；代码归档在独立仓库 `heitu-legacy` |

## 1. 部署架构

```
浏览器 ──HTTPS 443──> 宿主机 nginx (/etc/nginx/conf.d/solar-setup.conf)
  ├─ /                ──> 301 /erp/
  ├─ /pv/、/pv/api/   ──> 301 /erp/（旧系统已下线）
  ├─ /erp/            ──> 127.0.0.1:8080（web 容器 nginx，托管 SPA，base=/erp/）
  └─ /pv/api/erp/     ──> 127.0.0.1:8080 ──> backend:7200（Egg.js）
                                             └─> mysql:3306（仅容器网络，独立数据卷）
```

- `web` 仅映射回环地址 `127.0.0.1:8080`，必须经宿主机 nginx 访问，避免绕过 HTTPS 与限流。
- `backend`(7200) 与 `mysql`(3306) 不映射宿主端口。
- 数据卷：`solar-erp_mysql-data`（数据库）、`solar-erp_backend-storage`（上传文件）。
- 后端路由前缀固定 `/pv/api/erp`，健康检查 `GET /pv/api/erp/health`。

## 2. 首次部署

### 2.1 准备代码

推荐在服务器上直接克隆：

```bash
sudo mkdir -p /opt/solar-erp && sudo chown trae:trae /opt/solar-erp
git clone -b main https://github.com/heituTech/solar-setup.git /opt/solar-erp
```

服务器无法直连 GitHub 时，可在本地打包工作区（排除 `node_modules`、`.git`、`dist`、`.env`、`keys`）后上传解压到 `/opt/solar-erp`。

### 2.2 生成生产环境变量

在 `/opt/solar-erp/.env` 写入（**不要提交仓库**，权限 `600`）：

```ini
WEB_PORT=8080
DB_ROOT_PASSWORD=<openssl rand -hex 16>
APP_KEYS=<openssl rand -hex 32>
ERP_JWT_SECRET=<openssl rand -hex 32>
JWT_EXPIRES_IN=12h

# 账号硬删除验证码邮件（优先阿里邮箱 OAuth，不配置则无法执行硬删除）
ALI_MAIL_APP_ID=<alimail app id>
ALI_MAIL_APP_SECRET=<alimail app secret>
ALI_MAIL_SENDER=<sender@example.com>
MAIL_FROM="Solar ERP <sender@example.com>"
MAIL_DEV_MODE=false
DELETE_VERIFY_EMAIL=mincanzhang@gmail.com
```

```bash
cd /opt/solar-erp
DBP=$(openssl rand -hex 16); AK=$(openssl rand -hex 32); JWT=$(openssl rand -hex 32)
printf 'WEB_PORT=8080\nDB_ROOT_PASSWORD=%s\nAPP_KEYS=%s\nERP_JWT_SECRET=%s\nJWT_EXPIRES_IN=12h\n' "$DBP" "$AK" "$JWT" > .env
chmod 600 .env
```

> 未配置 RS256 公私钥时，后端使用 `ERP_JWT_SECRET` 的 HS256 模式（登录/鉴权自洽）。
> 如需切换 RS256，额外提供 `JWT_PRIVATE_KEY` / `JWT_PUBLIC_KEY`（多行 PEM 用 `\n` 转义）。

### 2.3 构建并启动

```bash
cd /opt/solar-erp
sudo docker compose build          # 首次较慢，需拉取 node/nginx/mysql 基础镜像
sudo docker compose up -d
sudo docker compose ps             # 期望 mysql/backend 为 healthy，web 为 Up
```

容器启动命令会自动执行 `create-db` + `migrate`（迁移记录在 `schema_migrations`，重复执行安全）。

### 2.4 初始化种子数据（仅首次）

```bash
sudo docker compose exec -T backend node scripts/seed.js
```

> `seed` 会写入/覆盖基础主数据（门店、产品、库存、供应商、测试账号）。生产已有业务数据时**不要执行**。
> 默认账号：`admin/admin123`、`manager/manager123`、`clerk/clerk123`、`engineer/engineer123`、`engineer2/engineer123`、`captain/captain123`。

## 3. 宿主机 nginx 接入

配置文件：`/etc/nginx/conf.d/solar-setup.conf`。生产只保留新系统的路由（443 server 块）：

```nginx
# ---- 光伏 ERP（Docker Compose，127.0.0.1:8080） ----
location ^~ /pv/api/erp/ {
    client_max_body_size 30m;
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 120s;
}

location = /erp { return 301 /erp/; }
location /erp/ {
    client_max_body_size 30m;
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 120s;
}

# 旧系统已下线：/pv 及旧接口统一跳转到新系统
location ~ ^/pv(/|$) { return 301 /erp/; }
location = / { return 301 /erp/; }
location / { return 301 /erp/; }
```

操作顺序（**禁止先覆盖后校验**）：

```bash
sudo cp -a /etc/nginx/conf.d/solar-setup.conf /etc/nginx/conf.d/solar-setup.conf.bak-erp-$(date +%Y%m%d%H%M%S)
# 编辑并替换为上述 location
sudo nginx -t && sudo systemctl reload nginx
# 失败则恢复备份：sudo cp -a <备份> /etc/nginx/conf.d/solar-setup.conf && sudo nginx -t && sudo systemctl reload nginx
```

要点：
- `^~ /pv/api/erp/` 优先级高于 `/pv` 跳转规则，API 请求不受影响。
- HTTP 80 默认 server 全站 301 到 `https://$host/erp/`，不再暴露旧系统接口。
- 宿主机默认 `client_max_body_size 5m`，ERP 上传放宽到 `30m`。
- 旧系统代码归档在独立仓库 `heitu-legacy`；服务器 `/opt/solar-setup` 仅保留备份，不对外提供服务。

## 4. 上线验证清单

服务器本机：

```bash
curl -s -o /dev/null -w "erp:%{http_code}\n"     http://127.0.0.1:8080/erp/
curl -s -o /dev/null -w "health:%{http_code}\n"  http://127.0.0.1:8080/pv/api/erp/health
curl -s -o /dev/null -w "auth:%{http_code}\n"    http://127.0.0.1:8080/pv/api/erp/notifications/unread-count  # 期望 401
```

外网 HTTPS：

```bash
curl -s -o /dev/null -w "erp:%{http_code}\n"    https://www.heitu.tech/erp/          # 200
curl -s -o /dev/null -w "root:%{http_code}\n"   https://www.heitu.tech/               # 301 → /erp/
curl -s -o /dev/null -w "api:%{http_code}\n"    https://www.heitu.tech/pv/api/erp/health  # 200
curl -s -o /dev/null -w "old:%{http_code}\n"    https://www.heitu.tech/pv/            # 301 → /erp/（旧系统已下线）
```

再用浏览器打开 `https://www.heitu.tech/erp/`，确认登录成功、金额显示为 `$X,XXX.XX`、切换中文/English/ខ្មែរ 正常。

## 5. 日常发布（更新版本）

```bash
cd /opt/solar-erp
git fetch origin main && git checkout -f -B main origin/main
sudo docker compose build
sudo docker compose up -d
sudo docker compose ps
sudo docker compose logs --tail=50 backend
```

- 迁移在后端容器启动时自动执行，无需单独跑。
- 仅前端改动也必须重新 `build`（镜像内已包含构建产物）。
- 发布后按第 4 节做一次健康检查。

## 6. 回滚

```bash
# 应用回滚到上一个提交
cd /opt/solar-erp
git checkout -f <上一个版本提交>
sudo docker compose build && sudo docker compose up -d

# 整体下线（数据卷保留，可再次 up 恢复）
sudo docker compose down

# 彻底删除（含数据库数据，危险，仅在确认无需保留时执行）
sudo docker compose down -v

# nginx 回滚
sudo cp -a /etc/nginx/conf.d/solar-setup.conf.bak-erp-<时间戳> /etc/nginx/conf.d/solar-setup.conf
sudo nginx -t && sudo systemctl reload nginx
```

## 7. 排错

| 现象 | 排查 |
|---|---|
| 502 / 504 | `sudo docker compose ps` 看容器是否 healthy；`docker compose logs backend` |
| 页面 404 | 确认访问的是 `/erp/`（带斜杠）；检查 web 容器与 nginx location |
| 接口 404 | 确认前缀 `/pv/api/erp`；后端路由未注册 |
| 上传 413 | 宿主机两处 location 的 `client_max_body_size` 需为 `30m` |
| 登录后立即 401 | `ERP_JWT_SECRET` 被改动导致旧 token 失效，重新登录即可 |
| 迁移报 checksum changed | 迁移文件被改动，先核对文件，禁止强行改库 |

日志：

```bash
sudo docker compose logs -f backend
sudo docker compose logs -f web
sudo docker compose logs -f mysql
```

## 8. 安全与运维注意事项

- `.env`、`keys/`、数据库备份**永不入库**；`.env` 权限保持 `600`。
- 数据库备份（建议每日至少一次）：

  ```bash
  sudo docker compose exec -T mysql sh -c 'exec mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction solar_erp' > /opt/solar-erp/backups/solar_erp_$(date +%Y%m%d).sql
  ```

- 修改 nginx 必须遵循「生成候选 → `nginx -t` → reload」流程，并保留带时间戳的备份。
- 生产只运行新系统；旧系统服务已 `stop + disable`，如需彻底清理可另行处理 `/opt/solar-setup`（数据库备份在 `/opt/solar-erp/backups/`）。
