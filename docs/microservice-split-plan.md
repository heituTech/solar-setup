# Solar ERP 微服务拆分路线图

> 配套文档：[module-map.md](./module-map.md)（代码模块）、[database-module-map.md](./database-module-map.md)（表归属）。
> 现状是**模块化单体**（Egg.js，20 个业务域 + common + 2 个共享包，单库 MySQL）。本计划给出**渐进式拆分**顺序，不追求一步到位。

---

## 1. 拆分原则

1. **绞杀者模式（Strangler Fig）**：不重写，逐个把域从单体中"勒"出来，旧路由逐步退役。
2. **先拆易独立、强内聚、弱耦合的域**，把最硬的核心（project 交易簇）留到最后。
3. **数据先归属、后拆库**：先在文档里定清每张表的归属域（见 database-module-map.md），再物理拆库。
4. **跨域调用走 API / 事件，不走直接 require**：当前单体里域间直接 `require('../x/service')`，拆分前要先收敛到门面（见 module-map §3 与本次 `project/index.js`）。
5. **共享库优先于网络服务**：纯逻辑、无状态、同步的代码（如 `pricing-core`）保持为共享 package，前后端共用，不要为拆而拆成 RPC。

---

## 2. 目标服务划分（候选）

| 候选服务 | 包含域 | 拥有表（核心） | 拆分难度 | 说明 |
|----------|--------|----------------|----------|------|
| **iam-service** | auth + master（用户/门店/权限部分） | users, stores, permissions, role_permissions, user_stores, *_codes | ★☆☆ | 最先拆。提供 JWT、用户/门店查询、数据范围（scope）校验 |
| **product-service** | pdm + supplier | products, product_*, suppliers, supplier_price_requests, package_publish_requests | ★★☆ | 主数据服务。products 被 15+ 表引用，拆后下游靠缓存 |
| **notification-service** | notification | notifications | ★☆☆ | 站内信 + 邮件。独立性最高，全库发通知改走事件 |
| **aftersales-service** | aftersales | service_*, warranty_*, aftersales_* | ★★☆ | 需查 project/sales_order，用只读视图或 API |
| **procurement-service** | procurement + procurement-cost + sales-pricing | dealer_quotes, quote_approvals, procurement_*, sales_product_pricing, sales_margin_default_rules | ★★★ | 三者有 10 条 FK 互绑 + 都依赖 products，与 product-service 紧耦合，建议同批或紧随其后 |
| **inventory-service** | inventory | stocks, stock_movements, material_* | ★★★ | 需 project/product 只读视图 |
| **finance-service** | finance | receivables, receipts | ★★★ | 需 project/sales_order 只读视图 |
| **targets-service** | targets | *_targets, *_performance, customer_conversion_rules, business_status_rules, equivalent_settings | ★★☆ | 依赖 commission（在核心域） |
| **core-erp（保留单体）** | project + sales + order-simulator + promotions + approvals + agent + dashboard + common | 其余 ~60 张表 | — | 长期保留为模块化单体，内部按子域治理 |
| **共享库（不拆服务）** | packages/pricing-core、packages/service-kit | — | — | 保持 package，前后端共用 |

---

## 3. 分阶段执行计划

### 阶段 0：收敛模块边界（已开始，本次完成第一步）
- [x] 产出 module-map / database-module-map，定清表归属与依赖。
- [x] 为 `project` 域建立公共门面 `src/project/index.js`，外部不再直接 require 其内部文件。
- [ ] 把 `common/permissions.js` 对 `auth/service` 的反向依赖切断（ROLES 常量下沉）。
- [ ] 把 `common/scheduled-jobs.js` 对业务域的直接 require 改为事件订阅或可注入的回调。
- [ ] 解开 `pdm ↔ sales-pricing` 双向 require（pdm 改产品时发事件，sales-pricing 订阅更新售价）。
- **退出标准**：域间依赖只剩"外部 require 对方门面 service"，无内部文件路径耦合；`npm run test:rules` 仍 95/95。

### 阶段 1：拆 IAM（auth + master）
- 抽出 `iam-service`：users / stores / permissions / role_permissions / user_stores / login_codes / register_codes / user_delete_codes。
- 单体保留 `user_id` / `store_id` 字段，但用户详情、角色、门店范围通过 IAM API/JWT claims 获取。
- `common/scope.js` 改为调 IAM 或解析 JWT 内的 store 列表。
- **退出标准**：单体启动不直连 users 表也能鉴权；UAT 全角色 E2E 通过。

### 阶段 2：拆 notification
- 抽出 `notification-service`：notifications 表 + 邮件发送。
- 单体里所有 `notificationService.xxx` 调用改为发事件（或 HTTP 调用通知服务）。
- **退出标准**：UAT 邮件仍发到 `MAIL_REDIRECT_TO=public@heitu.tech`（UAT），生产为空。

### 阶段 3：拆 product + supplier（主数据）
- 抽出 `product-service`：products / product_* / suppliers / supplier_price_requests / package_publish_requests。
- 下游服务（sales/inventory/project/procurement）建立产品只读缓存：按 `product_id` 存 名称/价格/可售状态/分类，失效靠 product 变更事件。
- 处理 `products.supplier_id` 跨域。
- **退出标准**：10 条 FK 中涉及 products 的先降级为应用校验或随 product-service 一起迁。

### 阶段 4：拆 procurement + sales-pricing（与阶段 3 紧邻）
- 抽出 `procurement-service`，包含 sales-pricing（URL 已在 /sales 下，逻辑是定价）。
- 因 10 条 FK 全在这三域之间，整体迁库最省事。
- **退出标准**：采购报价、售价维护、成本价在 UAT 走通。

### 阶段 5：拆 aftersales
- 抽出 `aftersales-service`。
- 对 project / sales_order 的引用改为：核心域暴露只读查询 API，或 aftersales 维护本地投影。
- **退出标准**：售后工单看板、SLA 在 UAT 通过。

### 阶段 6：拆 inventory / finance / targets
- 逐个拆，每个都需要 project / sales_order 的只读视图。
- 建议用**事件驱动投影**：核心域的 project/order 变更发事件，下游服务更新本地只读表，避免每次查 API。
- **退出标准**：库存出入库、财务收款、目标绩效在 UAT 通过。

### 阶段 7：核心域治理（长期）
- project + sales + order-simulator + promotions + approvals + agent + dashboard 保留为 `core-erp` 模块化单体。
- 内部可再按子域（CRM / 工程交付 / 佣金 / 订单）抽成独立服务，但那是更长期的事。

---

## 4. 拆分前的技术准备清单

- [ ] 引入服务间鉴权（service token / mTLS），IAM 先做。
- [ ] 引入事件总线（如 Redis Stream / Kafka），替换 `notification/events.js` 的进程内事件。
- [ ] 为每个域定义**对外 API 契约**（OpenAPI），门面 `index.js` 即契约的实现。
- [ ] 数据一致性：跨域写操作改为 Saga / 最终一致，去掉当前单体里的跨域 `withTransaction`（如 sales→inventory→finance 一个事务）。
- [ ] 可观测性：每个服务统一 request_id（已有 `common/request_id` 中间件），跨服务透传。
- [ ] 配置中心：当前 `.env` 单体配置，拆分后需分布式配置。
- [ ] 网关：`/pv/api/erp/<域>` 前缀天然适合按域路由到不同服务。

---

## 5. 风险与对策

| 风险 | 对策 |
|------|------|
| 跨域事务一致性丢失 | 单体里 sales→inventory→finance 用 `withTransaction` 一把梭，拆后必然分布式。优先用**事件驱动 + 对账**，关键资金操作（收款）保留在核心域或用 Saga |
| 产品价格缓存不一致 | product 变更发事件，下游缓存带版本号 + TTL，价格敏感操作实时查 product-service |
| 用户/门店数据膨胀 | IAM 只下发必要字段，下游不存用户 PII |
| 拆到一半新旧并存 | 绞杀者模式：网关按路由灰度，新服务接管部分流量，旧路由保留直到全量 |
| 测试基线漂移 | 每个服务独立测试套件；拆分前后都要跑 `test:rules` 95/95 基线 |
