# Solar ERP 光伏工程一体化系统

面向柬埔寨户用光伏市场的工程 ERP：覆盖「客户档案 → 线索/商机 → 勘测 → 多版本报价 → 合同/收款计划 → 采购/库存 → 施工 → 验收并网 → 佣金/目标 → 质保售后」全链路，内置页面与接口级 RBAC、审计、站内通知与邮件。

- 当前版本：`3.0.0`（monorepo，模块化单体）
- 生产地址：<https://www.heitu.tech/erp/> ｜ UAT：<https://uat.heitu.tech/erp/>
- API 前缀：`/pv/api/erp` ｜ 健康检查：`GET /pv/api/erp/health`
- 界面语言：中文 / English / ខ្មែរ（高棉语），默认中文

---

## 一、项目说明（中文）

### 1. 技术栈

| 层 | 选型 |
|---|---|
| 前端 | Vue 3.5 + Vite 6 + Element Plus + Pinia + vue-router + d3，history base `/erp/` |
| 后端 | Egg.js 3（Node ≥ 20），REST API，模块化单体 |
| 数据库 | MySQL 8（utf8mb4 / utf8mb4_unicode_ci），`mysql2` 连接池 |
| 鉴权 | JWT（生产 RS256，`keys/` 私钥签名；未配密钥时 HS256 + `ERP_JWT_SECRET` 兜底），每次请求回源校验账号状态 |
| 其他 | nodemailer（阿里邮箱 OAuth / SMTP 兜底）、pdfkit（报价单、套餐 PDF） |
| 部署 | Docker Compose：`mysql` + `backend`（7200）+ `web`（nginx，仅绑定 `127.0.0.1:8080`），外层宿主机 nginx 反代 HTTPS |

### 2. 仓库结构

```text
solar-setup/
├── apps/
│   ├── backend/                 Egg.js 后端（模块化单体）
│   │   ├── app.js               应用启动：DB、鉴权、权限同步、定时任务
│   │   ├── app/router.js        汇总各业务域 mount(router, app)
│   │   ├── src/<域>/            每个域自带 service.js + routes.js
│   │   ├── database/migrations/ 140 个 SQL 迁移（按文件名顺序执行）
│   │   ├── test/                24 个 node:test 测试文件
│   │   └── config/              Egg 配置（端口、JWT、上传、通知）
│   ├── frontend/                Vue3 前端（43 个 .vue 页面/组件）
│   │   └── src/{api,views,components,router,stores,i18n,layout,utils}
│   └── ...
├── packages/
│   ├── service-kit/             DB 连接、迁移执行器、JWT 鉴权中间件、事件、HTTP
│   └── pricing-core/            纯函数定价核心（前后端共用）
├── scripts/                     本地环境脚本（MySQL 启停、旧版微服务 env 生成）
├── docs/                        业务手册、模块地图、角色流程、PRD、评审记录
├── .trae/skills/                项目内 AI 技能（发布、UAT 查库、390px 视觉验证）
├── docker-compose.yml
└── DEPLOY.md                    Docker + nginx 部署手册（部分内容已过期，见 §11）
```

### 3. 架构与业务域

后端是**模块化单体**：每个业务域在 `apps/backend/src/<域>/` 下自包含 `service.js` 与 `routes.js`，通过 `mount(router, app)` 注册到统一路由；域之间**只通过对方导出的 service 协作**，为将来按域拆分服务预留边界。所有接口统一走 `app.auth`（`service-kit` 的 `createAuthMiddleware` + `permissions.checkRequest` 权限门禁）。

| 域 | API 前缀 | 核心职责 |
|---|---|---|
| auth | `/auth` | 登录/注册、用户、角色、权限目录 |
| orgchart | `/org-chart` | 组织架构、工程看板权限 |
| master | `/master` | 门店、工程师、施工队主数据、单号序列 |
| pdm | `/pdm` | 产品主数据、BOM、参数 EAV、套餐发布 |
| supplier | `/supplier` | 供应商、供应商价格审批 |
| project | `/project` | 项目全生命周期 + CRM（客户/线索/商机）+ 佣金 + 退款/转移（**最大核心域，约 60 张表**） |
| targets | `/project/monthly-targets` 等 | 门店/员工月度目标、绩效案例（URL 挂 project 下） |
| approvals | `/approvals`、`/approval-flows` | 审批流中心（目标、客户、线索、商机、退款等） |
| sales | `/sales` | 门店销售订单 |
| sales-pricing | `/sales/product-pricing`、`/sales/pricing` | 售价维护、统一报价试算 |
| promotions | `/promotions` | 促销活动 |
| order-simulator | `/order-simulator` | 项目订单模拟器（含 PDF、操作日志） |
| procurement | `/procurement` | 采购报价、审批、产品属性 |
| procurement-cost | `/procurement/cost-prices` | 采购成本价 |
| inventory | `/inventory` | 库存、出入库、领料退料、工具借还 |
| finance | `/finance` | 应收、收款 |
| aftersales | `/aftersales` | 售后工单、服务单、保修 |
| notification | `/notifications` | 站内通知 + 邮件 |
| agent | `/agent` | 移动端聚合接口 |
| common | `/health`、`/audit-logs`、`/files` | 横切：审计、文件、作用域、锁、定时任务 |
| dashboard | 无独立路由（project 调用） | 首页看板聚合 |

前端页面按域分目录：`views/{project,customers,sales,procurement,inventory,finance,aftersales,pdm,master,targets,approvals,promotions,order-simulator,supplier,engineering,notification,auth,system}`，另有 `DashboardView.vue`、`LoginView.vue`。

### 4. 角色与权限

角色定义在 [apps/backend/src/auth/service.js](apps/backend/src/auth/service.js)：`admin`、`store_manager`、`store_clerk`、`finance`、`warehouse`、`electrical_engineer`、`structural_engineer`、`construction_captain`、`procurement_specialist`、`supplier`，以及自助注册占位角色 `applicant`。

- `admin` 恒通过；门店角色按 `user_stores` 限定数据范围；公司职能角色（finance/warehouse/procurement_specialist）可跨门店。
- 页面与接口权限存于 `permissions` / `role_permissions`，启动时由 `PAGE_CATALOG` + `app.router.stack` 自动同步；权限变更按请求实时读取。
- 前端登录与 `/auth/me` 返回页面权限码，菜单与路由据此过滤。

### 5. 数据与迁移

- 迁移目录：`apps/backend/database/migrations/`，当前 **140 个 `.sql`**，按文件名排序执行，`schema_migrations` 记录 sha256 校验；改动已执行文件会报 `Migration checksum changed`（禁止强行改库）。
- UAT 实库约 **118 张表**；全库只有 10 条数据库级外键，其余为应用层软引用（`*_id`）。
- 全局耦合点：`users`、`stores` 被几乎所有表引用；`products` 被 15+ 表引用；`projects` 被 25+ 表引用 → 拆微服务时的优先顺序见 [docs/database-module-map.md](docs/database-module-map.md)。
- 迁移执行器在 `packages/service-kit/migrate.js`，使用 `process.cwd()` 定位 `database/migrations`，因此必须在 `apps/backend` 目录（或通过 workspace 脚本）执行。

### 6. 本地开发

前置：Node.js ≥ 20、npm、MySQL 8（本机或 Docker）。

```bash
npm install

# 1) 准备后端环境变量（按需修改 DB 账号密码）
#    Windows PowerShell:
Copy-Item apps/backend/.env.example apps/backend/.env
#    macOS / Linux:
cp apps/backend/.env.example apps/backend/.env

# 2) 启动本地 MySQL（仅 Windows 且 MySQL 装在 D:\mysql 时可用）
npm run db:start

# 3) 建库 + 执行迁移 + 写入基础种子数据
npm run create-db
npm run migrate
npm run seed

# 4) 同时启动后端（7200）与前端（5273，Vite 代理 /pv/api/erp → 7200）
npm run dev
```

访问 <http://localhost:5273/erp/>。种子账号（仅开发/首次初始化，生产已有数据时**不要**再执行 `seed`）：

| 账号 | 密码 | 角色 |
|---|---|---|
| admin | admin123 | 系统管理员 |
| manager | manager123 | 店长 |
| clerk | clerk123 | 店员 |
| engineer / engineer2 | engineer123 | 电气工程师 |
| captain | captain123 | 施工队长 |

常用脚本：

```bash
npm run dev:api        # 仅后端（egg-bin dev）
npm run dev:web        # 仅前端（vite）
npm run build          # 前端生产构建（输出 apps/frontend/dist）
npm run db:stop        # 停止本地 MySQL（Windows）
```

### 7. 测试

后端使用 Node 内置 `node:test`，共 24 个测试文件，覆盖销售规则、项目阶段/结算、佣金、目标、定价、订单模拟器、权限、采购等：

```bash
npm test               # 全量：采购 + PDM + 可售 + 规则
npm run test:rules
npm run test:commission
npm run test:pdm
npm run test:sellable
npm run test:procurement   # 带覆盖率门槛：行/分支/函数 ≥ 85%
```

前端暂无单元测试；UI 回归使用 `.trae/skills/cdp-390-verify`（Chrome headless + 390px 视口截图与 console 检查）。

### 8. 构建与部署

**分支模型（三级）**：`dev` 日常开发 → `uat` 部署 UAT 供测试 → `main` 始终等于生产运行代码；生产发布需用户当轮明确指令。

```bash
# Docker Compose 本地/服务器构建
npm run docker:build
npm run docker:up
npm run docker:ps
npm run docker:logs

# 首次初始化种子（仅空库）
npm run docker:seed
```

- 容器启动时自动执行 `create-db` + `migrate`；`schema_migrations` 保证幂等。
- `web` 仅映射 `127.0.0.1:${WEB_PORT:-8080}`，必须经宿主机 nginx 反代；`backend:7200`、`mysql:3306` 不对宿主机暴露。
- 生产 `.env` 必须覆盖：`DB_ROOT_PASSWORD`、`APP_KEYS`、`ERP_JWT_SECRET`（`openssl rand -hex` 生成），权限 600，永不入库。
- UAT 必须保留 `MAIL_REDIRECT_TO=public@heitu.tech`，生产必须留空（真实收件人）。
- 完整部署、nginx 配置、验证清单、回滚与排错见 [DEPLOY.md](DEPLOY.md) 与 [.trae/skills/solar-erp-release/SKILL.md](.trae/skills/solar-erp-release/SKILL.md)。

### 9. 多语言约定

- 中文原文直接作为 i18n key（`t('中文文案')`），中文环境回退为 key，无需维护中文词典。
- 英文词典：`apps/frontend/src/i18n/locales/en/`；高棉语：`.../km/`，按模块拆分（21 个模块文件），新增中文文案需同步补 `en` 与 `km`。
- 金额统一显示 `$X,XXX.XX`；切换语言状态存 `localStorage.erp_lang`。

### 10. 文档索引

| 文档 | 内容 |
|---|---|
| [docs/module-map.md](docs/module-map.md) | 代码模块化单体地图、域依赖矩阵、边界问题 |
| [docs/database-module-map.md](docs/database-module-map.md) | 118 张表按域归属、拆分建议 |
| [docs/BUSINESS_MANUAL.md](docs/BUSINESS_MANUAL.md) | 业务操作手册 |
| [docs/ROLE_BUSINESS_FLOWS.md](docs/ROLE_BUSINESS_FLOWS.md) | 各角色业务流程 |
| [docs/guides/](docs/guides/) | 按角色（管理员/店长/店员/财务/仓库/工程师/队长/采购/供应商）的操作指南 |
| [docs/PRD_SALES_OPPORTUNITY_KANBAN.md](docs/PRD_SALES_OPPORTUNITY_KANBAN.md) | 销售商机看板 PRD |
| [docs/PRD_AFTERSALES_TICKET_KANBAN.md](docs/PRD_AFTERSALES_TICKET_KANBAN.md) | 售后工单看板 PRD |
| [docs/SALES_TRANSFER_COMMISSION_RULES.md](docs/SALES_TRANSFER_COMMISSION_RULES.md) | 客户/商机转移与佣金规则 |
| [docs/microservice-split-plan.md](docs/microservice-split-plan.md) | 微服务拆分方案（规划） |
| [docs/token-saving-guide.md](docs/token-saving-guide.md) | AI 协作时的检索/技能使用约定 |
| [.trae/documents/系统完整说明.md](.trae/documents/系统完整说明.md) | 早期系统全量说明（部分内容已滞后） |

### 11. 现状与注意事项

1. **`DEPLOY.md` 主机信息过期**：文中第 0 节仍把 `120.24.206.32` 写成生产机，实际该机是 UAT；当前生产为 `23.254.214.21`（`www.heitu.tech`），以 `.trae/skills/solar-erp-release/SKILL.md` 为准，部署前先核对。
2. **旧微服务脚本残留**：`scripts/setup-local-env.js`（`npm run setup:env`）仍按 identity/sales/delivery/finance/hrms 五个服务生成 `keys/` 与 env，与当前模块化单体不一致，日常开发无需运行。
3. **本机专用脚本**：`db:start` / `db:stop` 硬编码 `D:\mysql\bin\mysqld.exe`，只能在本机 Windows 环境使用；其他环境请用 Docker 或自建 MySQL。
4. **域边界仍有耦合**：`pdm ↔ sales-pricing`、`project` 路由层直接调用 finance/inventory/dashboard/notification 等，拆服务前需先收敛（详见 `docs/module-map.md` §3）。
5. **无数据库级外键**：一致性依赖应用层，新增跨域引用需自行保证清理/校验逻辑。
6. **测试覆盖不均**：仅后端规则与采购有自动化测试，前端依赖 UAT 人工/截图回归。
7. **仓库杂物**：根目录存在 `deploy3.tar`（已跟踪）及未跟踪的 `deploy4.tar`、`deploy5.tar`、`.tmp_deploy/`、`.screenshots/`、`backups/`，均不应进入发布产物，建议后续清理或加入忽略。
8. **任务数据实时性**：`app.js` 每小时发送勘测预约提醒；`common/scheduled-jobs` 负责每日通知清理与月末佣金结算（幂等 + 执行日志 + 失败告警）。

---

## Project Description (English)

### 1. Overview

Solar ERP is an integrated ERP for residential PV (solar) engineering, built for the Cambodian market. It covers the full lifecycle: customer records → leads/opportunities → site survey → multi-version quotations → contracts & payment plans → procurement/inventory → construction → acceptance & grid connection → commissions & sales targets → warranty and after-sales service. It ships with page- and API-level RBAC, audit logs, in-app notifications and email.

- Version: `3.0.0` (npm-workspaces monorepo, modular monolith)
- Production: <https://www.heitu.tech/erp/> ｜ UAT: <https://uat.heitu.tech/erp/>
- API prefix: `/pv/api/erp` ｜ Health check: `GET /pv/api/erp/health`
- UI languages: Chinese / English / Khmer (ខ្មែរ), Chinese by default

### 2. Tech Stack

| Layer | Choice |
|---|---|
| Frontend | Vue 3.5, Vite 6, Element Plus, Pinia, vue-router, d3; history base `/erp/` |
| Backend | Egg.js 3 on Node ≥ 20, REST API, modular monolith |
| Database | MySQL 8 (utf8mb4), `mysql2` pool |
| Auth | JWT — RS256 in production (`keys/`), HS256 fallback via `ERP_JWT_SECRET`; user status re-checked from DB on every request |
| Integrations | nodemailer (Aliyun Mail OAuth, SMTP fallback), pdfkit (quotation & package PDFs) |
| Deployment | Docker Compose: `mysql` + `backend` (7200) + `web` (nginx, bound to `127.0.0.1:8080` only), fronted by host nginx with HTTPS |

### 3. Repository Layout

```text
solar-setup/
├── apps/
│   ├── backend/                Egg.js backend (modular monolith)
│   │   ├── app.js              DB, auth, permission sync, scheduled jobs
│   │   ├── app/router.js       mounts every business domain
│   │   ├── src/<domain>/       self-contained service.js + routes.js
│   │   ├── database/migrations/ 140 SQL migrations (ordered by filename)
│   │   ├── test/               24 node:test files
│   │   └── config/             port, JWT, upload, notification settings
│   ├── frontend/               Vue 3 SPA (43 .vue files)
│   │   └── src/{api,views,components,router,stores,i18n,layout,utils}
├── packages/
│   ├── service-kit/            DB, migration runner, JWT middleware, events, HTTP
│   └── pricing-core/           pure pricing functions shared by both sides
├── scripts/                    local env helpers (MySQL start/stop, legacy env generator)
├── docs/                       business manual, module maps, role flows, PRDs, reviews
├── .trae/skills/               project AI skills (release, UAT DB query, 390px visual check)
├── docker-compose.yml
└── DEPLOY.md                   Docker + nginx deployment guide (partly outdated, see §12)
```

### 4. Architecture & Domains

The backend is a **modular monolith**. Each domain under `apps/backend/src/<domain>/` owns `service.js` and `routes.js` and registers itself via `mount(router, app)`. Domains collaborate **only through each other's exported services**, which keeps future service extraction feasible. Every request passes through `app.auth` (`service-kit`'s `createAuthMiddleware` plus `permissions.checkRequest`).

| Domain | API prefix | Responsibility |
|---|---|---|
| auth | `/auth` | Login/registration, users, roles, permission catalog |
| orgchart | `/org-chart` | Org chart and engineering Kanban access |
| master | `/master` | Stores, engineers, crews, sequence numbers |
| pdm | `/pdm` | Products, BOM, parameter EAV, package publishing |
| supplier | `/supplier` | Suppliers and supplier price approvals |
| project | `/project` | Project lifecycle + CRM (customers/leads/opportunities) + commissions + refunds/transfers (**largest domain, ~60 tables**) |
| targets | `/project/monthly-targets` etc. | Monthly store/staff targets and performance cases |
| approvals | `/approvals`, `/approval-flows` | Approval center (targets, customers, leads, opportunities, refunds) |
| sales | `/sales` | Retail sales orders |
| sales-pricing | `/sales/product-pricing`, `/sales/pricing` | Price maintenance, unified quote calculation |
| promotions | `/promotions` | Promotions |
| order-simulator | `/order-simulator` | Project order simulator (PDF, operation logs) |
| procurement | `/procurement` | Purchase quotes, approvals, product attributes |
| procurement-cost | `/procurement/cost-prices` | Purchase cost prices |
| inventory | `/inventory` | Stock, in/out, picking/returns, tool loans |
| finance | `/finance` | Receivables and payments |
| aftersales | `/aftersales` | After-sales tickets, service orders, warranties |
| notification | `/notifications` | In-app notifications and email |
| agent | `/agent` | Mobile aggregation endpoints |
| common | `/health`, `/audit-logs`, `/files` | Cross-cutting: audit, files, scoping, locks, scheduled jobs |
| dashboard | no dedicated route | Home dashboard aggregation |

Frontend views mirror the domains under `views/{project,customers,sales,procurement,inventory,finance,aftersales,pdm,master,targets,approvals,promotions,order-simulator,supplier,engineering,notification,auth,system}`, plus `DashboardView.vue` and `LoginView.vue`.

### 5. Roles & Permissions

Roles are defined in [apps/backend/src/auth/service.js](apps/backend/src/auth/service.js): `admin`, `store_manager`, `store_clerk`, `finance`, `warehouse`, `electrical_engineer`, `structural_engineer`, `construction_captain`, `procurement_specialist`, `supplier`, plus `applicant` for self-registration pending assignment.

- `admin` always passes; store roles are scoped by `user_stores`; company roles (finance/warehouse/procurement_specialist) can work across stores.
- Page and API permissions live in `permissions` / `role_permissions`, synced at startup from `PAGE_CATALOG` and `app.router.stack`; changes take effect on the next request.
- Login and `/auth/me` return page permission codes used to filter menus and routes.

### 6. Data & Migrations

- Migrations: `apps/backend/database/migrations/`, currently **140 `.sql` files**, executed in filename order and recorded (with sha256 checksums) in `schema_migrations`. Editing an applied file raises `Migration checksum changed` — never force it.
- UAT has roughly **118 tables**. Only 10 real foreign keys exist; everything else is application-level soft references (`*_id`).
- Global coupling points: `users` and `stores` are referenced everywhere, `products` by 15+ tables, `projects` by 25+ tables. Extraction order is discussed in [docs/database-module-map.md](docs/database-module-map.md).
- The runner is `packages/service-kit/migrate.js`; it resolves `database/migrations` from `process.cwd()`, so run it from `apps/backend` (or through the workspace scripts).

### 7. Local Development

Prerequisites: Node.js ≥ 20, npm, MySQL 8 (local or Docker).

```bash
npm install

# 1) Backend env file
cp apps/backend/.env.example apps/backend/.env      # PowerShell: Copy-Item ...

# 2) Start local MySQL (Windows only, expects D:\mysql)
npm run db:start

# 3) Create schema, migrate, seed
npm run create-db
npm run migrate
npm run seed

# 4) Backend (7200) + frontend (5273, proxying /pv/api/erp to 7200)
npm run dev
```

Open <http://localhost:5273/erp/>. Seeded accounts (development/first init only — do **not** re-run `seed` against a populated production DB):

| Account | Password | Role |
|---|---|---|
| admin | admin123 | System administrator |
| manager | manager123 | Store manager |
| clerk | clerk123 | Store clerk |
| engineer / engineer2 | engineer123 | Electrical engineer |
| captain | captain123 | Construction captain |

Useful scripts:

```bash
npm run dev:api        # backend only (egg-bin dev)
npm run dev:web        # frontend only (vite)
npm run build          # frontend production build into apps/frontend/dist
npm run db:stop        # stop local MySQL (Windows)
```

### 8. Tests

Backend tests use Node's built-in `node:test` (24 files) covering sales rules, project stages/settlement, commissions, targets, pricing, order simulator, permissions and procurement:

```bash
npm test               # all: procurement + PDM + sellable + rules
npm run test:rules
npm run test:commission
npm run test:pdm
npm run test:sellable
npm run test:procurement   # enforces ≥ 85% line/branch/function coverage
```

There are no frontend unit tests; UI regression relies on `.trae/skills/cdp-390-verify` (headless Chrome, 390px viewport, screenshots and console checks).

### 9. Build & Deployment

**Three-tier branch model**: `dev` for daily work → `uat` deployed to UAT for testing → `main` always equals production code. Production releases require an explicit user instruction in the current turn.

```bash
npm run docker:build
npm run docker:up
npm run docker:ps
npm run docker:logs

# first-time seed on an empty database
npm run docker:seed
```

- Containers run `create-db` + `migrate` on startup; `schema_migrations` keeps this idempotent.
- `web` publishes only `127.0.0.1:${WEB_PORT:-8080}` and must be reached through host nginx; `backend:7200` and `mysql:3306` are not exposed.
- Production `.env` must override `DB_ROOT_PASSWORD`, `APP_KEYS`, `ERP_JWT_SECRET` (generate with `openssl rand -hex`), keep mode 600, and never commit it.
- UAT must keep `MAIL_REDIRECT_TO=public@heitu.tech`; production must leave it empty.
- Full deployment, nginx, verification, rollback and troubleshooting: [DEPLOY.md](DEPLOY.md) and [.trae/skills/solar-erp-release/SKILL.md](.trae/skills/solar-erp-release/SKILL.md).

### 10. Internationalization

- Chinese source strings are the i18n keys (`t('中文文案')`); the Chinese locale falls back to the key itself, so no zh dictionary is maintained.
- English dictionaries: `apps/frontend/src/i18n/locales/en/`; Khmer: `.../km/`, split into 21 module files. New Chinese copy must be added to both `en` and `km`.
- Money is rendered as `$X,XXX.XX`; the selected language is stored in `localStorage.erp_lang`.

### 11. Documentation Index

| Document | Content |
|---|---|
| [docs/module-map.md](docs/module-map.md) | Domain map, dependency matrix, boundary issues |
| [docs/database-module-map.md](docs/database-module-map.md) | Table ownership across 118 tables, extraction advice |
| [docs/BUSINESS_MANUAL.md](docs/BUSINESS_MANUAL.md) | Business operations manual |
| [docs/ROLE_BUSINESS_FLOWS.md](docs/ROLE_BUSINESS_FLOWS.md) | Per-role business flows |
| [docs/guides/](docs/guides/) | Role guides (admin, manager, clerk, finance, warehouse, engineers, captain, procurement, supplier) |
| [docs/PRD_SALES_OPPORTUNITY_KANBAN.md](docs/PRD_SALES_OPPORTUNITY_KANBAN.md) | Sales opportunity Kanban PRD |
| [docs/PRD_AFTERSALES_TICKET_KANBAN.md](docs/PRD_AFTERSALES_TICKET_KANBAN.md) | After-sales ticket Kanban PRD |
| [docs/SALES_TRANSFER_COMMISSION_RULES.md](docs/SALES_TRANSFER_COMMISSION_RULES.md) | Ownership transfer and commission rules |
| [docs/microservice-split-plan.md](docs/microservice-split-plan.md) | Microservice extraction plan |
| [docs/token-saving-guide.md](docs/token-saving-guide.md) | AI collaboration / search conventions |
| [.trae/documents/系统完整说明.md](.trae/documents/系统完整说明.md) | Earlier full system description (partly outdated) |

### 12. Current State & Caveats

1. **`DEPLOY.md` host info is stale**: §0 still lists `120.24.206.32` as production, but that host is UAT. Current production is `23.254.214.21` (`www.heitu.tech`). Treat `.trae/skills/solar-erp-release/SKILL.md` as the source of truth and verify before deploying.
2. **Legacy microservice script**: `scripts/setup-local-env.js` (`npm run setup:env`) still generates env files for the old identity/sales/delivery/finance/hrms services and is not needed for the current monolith.
3. **Machine-specific scripts**: `db:start` / `db:stop` hard-code `D:\mysql\bin\mysqld.exe` and only work on this Windows machine; use Docker or your own MySQL elsewhere.
4. **Remaining domain coupling**: `pdm ↔ sales-pricing`, and the `project` routes call finance/inventory/dashboard/notification directly. See `docs/module-map.md` §3 before splitting services.
5. **No database-level foreign keys**: consistency is enforced in application code; new cross-domain references need explicit cleanup/validation.
6. **Uneven test coverage**: only backend rules and procurement have automated tests; the frontend relies on manual/UAT screenshot regression.
7. **Repository clutter**: root-level `deploy3.tar` is tracked, while `deploy4.tar`, `deploy5.tar`, `.tmp_deploy/`, `.screenshots/` and `backups/` are untracked clutter. They should be cleaned up or ignored rather than shipped.
8. **Background jobs**: `app.js` sends survey-appointment reminders hourly; `common/scheduled-jobs` handles daily notification cleanup and month-end commission settlement (idempotent, logged, alerts on failure).
