# Solar ERP 代码模块梳理（模块化单体地图）

> 目的：把后端代码、数据库、前端按业务域理清边界，作为将来切微服务的依据；同时让后续改需求时能**先定位模块再动手**，避免全仓库 Grep 浪费 token。
>
> 后端架构是**模块化单体**（见 `apps/backend/package.json` 描述与 `app/router.js` 注释）：每个业务域在 `apps/backend/src/<域>/` 下自包含 `service.js` + `routes.js`，通过 `mount(router, app)` 注册路由，域之间**只应通过对方导出的 service 协作**。

---

## 0. 总览

- 后端入口：`apps/backend/app.js`（Egg.js），路由汇总：`apps/backend/app/router.js`。
- 统一 API 前缀：`/pv/api/erp/<域>/...`，鉴权中间件统一走 `app.auth`（由 `service-kit` 的 `createAuthMiddleware` 提供）。
- 共享包：`packages/service-kit`（DB/迁移/鉴权/HTTP/事件）、`packages/pricing-core`（纯函数定价核心，前后端共用）。
- 已挂载业务域（20 个）+ 横切（common / dashboard）= 见下表。

| 域 | API 前缀 | 前端页面 | 核心职责 |
|----|----------|----------|----------|
| auth | `/auth` | `auth/` | 登录/注册/用户/角色/权限 |
| orgchart | `/org-chart` | `engineering/EngineeringKanbanView` | 组织架构 + 工程看板权限 |
| master | `/master` | `master/MasterDataView` | 门店、工程师、施工队主数据 |
| pdm | `/pdm` | `pdm/` | 产品主数据、BOM、参数 EAV、套餐 |
| supplier | `/supplier` | `supplier/` | 供应商、供应商价格审批 |
| project | `/project` | `project/`、`customers/` | 项目全生命周期 + CRM（客户/线索/商机）+ 佣金 + 退款 |
| targets | `/project/monthly-targets` 等 | `targets/` | 门店/员工目标、绩效案例（URL 挂在 project 下） |
| approvals | `/approvals`、`/approval-flows` | `approvals/` | 审批流中心（目标/客户/线索/商机/退款等） |
| sales | `/sales` | `sales/` | 销售订单 |
| sales-pricing | `/sales/product-pricing`、`/sales/pricing` | `sales/ProductPricingView` | 售价维护、统一报价试算（URL 挂在 sales 下） |
| promotions | `/promotions` | `promotions/` | 促销活动 |
| order-simulator | `/order-simulator` | `order-simulator/` | 项目订单模拟器 |
| procurement | `/procurement` | `procurement/` | 采购报价、审批、产品属性 |
| procurement-cost | `/procurement/cost-prices` | `procurement/ProcurementCostView` | 采购成本价（URL 挂在 procurement 下） |
| inventory | `/inventory` | `inventory/` | 库存、出入库、领料退料、工具 |
| finance | `/finance` | `finance/` | 应收、收款 |
| aftersales | `/aftersales` | `aftersales/` | 售后工单、服务单、保修 |
| notification | `/notifications` | `notification/` | 站内通知 + 邮件 |
| agent | `/agent` | （移动端集成） | 移动端聚合接口 |
| common | `/health`、`/audit-logs`、`/files` | — | 横切：DB/审计/文件/作用域/编码/锁/定时任务 |
| dashboard | （无独立路由，由 project 路由调用） | `DashboardView` | 首页看板聚合 |

---

## 1. 逐域详情

### auth（认证与权限 / IAM 边界）
- 关键文件：`src/auth/service.js`、`src/auth/routes.js`
- 拥有表：`users`、`login_codes`、`register_codes`、`user_delete_codes`、`permissions`、`role_permissions`、`user_stores`
- 被依赖：`common/permissions.js` 反向 require `auth/service` 的 `ROLES`（⚠ 见边界问题 §3）
- 前端：`auth/UsersView`、`auth/RolesView`、`auth/RegisterView`、`LoginView`

### master（主数据）
- 关键文件：`src/master/service.js`、`src/master/routes.js`
- 拥有表：`stores`、`engineers`、`crews`、`sys_sequences`
- 依赖：仅 common
- 前端：`master/MasterDataView`

### pdm（产品数据管理）
- 关键文件：`src/pdm/service.js`、`src/pdm/parameters.js`、`src/pdm/package-pdf.js`、`src/pdm/routes.js`
- 拥有表：`products`、`product_bom_items`、`product_categories`、`product_parameter_definitions`、`category_parameter_templates`、`product_parameter_values`、`package_publish_requests`
- 依赖：common、`sales-pricing`（pdm 改产品时联动售价，⚠ 见边界问题）
- 被依赖：`project`、`sales`、`inventory`、`approvals`、`sales-pricing`、`procurement`、`order-simulator`（产品是全局主数据，被几乎所有域引用）
- 前端：`pdm/PdmView`、`pdm/ProductParametersView`

### supplier（供应商）
- 关键文件：`src/supplier/service.js`、`src/supplier/routes.js`
- 拥有表：`suppliers`、`supplier_price_requests`
- 依赖：common、`procurement-cost`
- 前端：`supplier/SupplierProductsView`、`supplier/SupplierPriceApprovalsView`

### project（项目 + CRM + 佣金，最大最核心的域）
- 关键文件：
  - `service.js`（项目 CRUD、阶段流转、客户/线索/商机的主服务）
  - `prospect-service.js`、`lead-prospect-stats.js`、`lead-referrer.js`、`level.js`、`stages.js`
  - `commission-service.js`、`commission-calc.js`、`commission-rule-policy-service.js`、`prospect-commission-service.js`、`settlement-rules.js`
  - `refund-service.js`、`transfer-service.js`、`unbound-project-service.js`
  - `sales-rules.js`
  - `routes.js`（超大，挂载本域 + 调 dashboard）
- 拥有表（约 60 张，占全库一半）：
  - 项目：`projects`、`project_engineers`、`project_survey_appointments`、`project_solution_confirmations`、`electrical_quotes`、`electrical_quote_items`、`structural_quotes`、`structural_quote_items`、`project_construction_preparations`、`project_assembly_tasks`、`project_commissioning_checks`、`project_requirement_sheets`、`project_compliance_checks`、`project_safety_briefings`、`project_change_orders`、`project_followups`、`project_customer_trainings`、`project_stage_controls`、`project_packages`、`surveys`、`quotes`、`contracts`、`payment_plans`、`constructions`、`construction_logs`、`acceptances`、`warranties`、`project_costs`、`tools`、`tool_loans`
  - CRM：`customers`、`customer_levels`、`customer_delete_requests`、`customer_level_change_requests`、`customer_owner_change_requests`、`customer_refunds`、`leads`、`lead_followups`、`lead_claim_requests`、`lead_duplicate_arbitrations`、`lead_transfers`、`prospects`、`prospect_levels`、`prospect_loss_requests`、`prospect_conversion_requests`、`prospect_order_links`
  - 佣金：`commission_rules`、`commission_records`、`commission_adjustments`、`commission_rule_policies`、`commission_calc_runs`、`commission_month_locks`、`commission_refund_adjustments`、`prospect_commission_settlements`、`manager_commission_snapshots`
  - 流转：`ownership_transfer_requests`、`project_create_requests`
- 依赖：common、`pdm`；路由层额外依赖 `finance`、`inventory`、`dashboard`、`notification`、`common/scheduled-jobs`（部分 lazy require）
- 被依赖：几乎所有域（见 §2 依赖矩阵）—— `project` 是系统的中心枢纽
- 前端：`project/ProjectsView`、`project/ProjectDetailView`、`project/ProjectExecutionPanel`、`project/ProjectOperationDialog`；`customers/CustomersView`、`customers/LeadsView`、`customers/ProspectsView`、`customers/ProspectLevelsView`；`sales/CommissionsView`、`sales/CommissionRulePoliciesPanel`、`sales/SalesActivityView`；`engineering/EngineeringKanbanView`

### targets（目标与绩效）
- 关键文件：`service.js`、`performance-service.js`、`target-rules.js`、`routes.js`
- 拥有表：`store_monthly_targets`、`staff_monthly_targets`、`customer_conversion_rules`、`business_status_rules`、`equivalent_settings`、`staff_target_change_requests`、`sales_performance_cases`、`sales_performance_case_events`
- 依赖：common、`project/commission-service`、`project/transfer-service`、`notification`
- 前端：`targets/MonthlyTargetsView`（含 `components/`）

### approvals（审批中心）
- 关键文件：`service.js`、`routes.js`
- 拥有表：`approval_flows`
- 依赖：`project`（service / prospect-service / transfer-service / unbound-project-service / refund-service）、`inventory`、`pdm`、`targets`、`notification`
- 前端：`approvals/ApprovalsView`、`approvals/TargetApprovalSummary`

### sales（销售订单）
- 关键文件：`service.js`、`routes.js`
- 拥有表：`sales_orders`、`sales_order_items`
- 依赖：common、`project/service`、`project/commission-service`、`finance`、`pdm`、`inventory`、`promotions`
- 前端：`sales/SalesOrdersView`

### sales-pricing（售价与报价试算）
- 关键文件：`service.js`、`quote-service.js`、`routes.js`
- 拥有表：`sales_product_pricing`、`sales_margin_default_rules`
- 依赖：common、`pdm`（lazy）、`promotions`（lazy）、`notification/events`
- 被依赖：`order-simulator`、`procurement-cost`、`pdm`
- 前端：`sales/ProductPricingView`

### promotions（促销）
- 关键文件：`service.js`、`routes.js`
- 拥有表：`promotions`、`promotion_logs`
- 依赖：仅 common（被多个域调用）
- 被依赖：`order-simulator`、`sales`、`project/refund-service`、`sales-pricing`
- 前端：`promotions/PromotionsView`

### order-simulator（项目订单模拟器）
- 关键文件：`service.js`、`lifecycle.js`、`policy.js`、`operation-log.js`、`pdf.js`、`routes.js`
- 拥有表：`order_simulations`、`order_simulation_items`、`order_simulation_operation_logs`
- 依赖：common、`promotions`、`sales-pricing`、`notification`（lifecycle 触发提醒）
- 前端：`order-simulator/OrderSimulatorView`

### procurement（采购）
- 关键文件：`service.js`、`logic.js`、`product-attributes.js`、`routes.js`
- 拥有表：`dealer_quotes`、`quote_approvals`、`procurement_change_logs`、`procurement_idempotency`、`procurement_product_attributes`
- 依赖：common、`notification`、`procurement-cost`；`service.js` 消费 `@solar/pricing-core` 的 `buildQuote`
- 前端：`procurement/ProcurementView`、`procurement/ProcurementAttributesView`

### procurement-cost（采购成本价）
- 关键文件：`service.js`、`routes.js`
- 拥有表：（无独立表，读 `products` 的成本字段 + `procurement_product_attributes`）
- 依赖：common、`sales-pricing`
- 被依赖：`supplier`、`procurement`
- 前端：`procurement/ProcurementCostView`

### inventory（库存）
- 关键文件：`service.js`、`routes.js`
- 拥有表：`stocks`、`stock_movements`、`material_issues`、`material_issue_items`、`material_returns`
- 依赖：common、`project/service`、`finance`、`pdm`
- 被依赖：`sales`、`approvals`、`agent`、`project/routes`、`dashboard`
- 前端：`inventory/InventoryView`

### finance（财务）
- 关键文件：`service.js`、`routes.js`
- 拥有表：`receivables`、`receipts`
- 依赖：common、`project/service`、`project/commission-service`、`project/settlement-rules`
- 被依赖：`sales`、`inventory`、`agent`、`project/routes`、`dashboard`
- 前端：`finance/FinanceView`

### aftersales（售后）
- 关键文件：`service.js`、`ticket-service.js`、`ticket-routes.js`、`ticket-owner-rules.js`、`routes.js`
- 拥有表：`service_requests`、`service_orders`、`service_visits`、`warranty_claims`、`service_feedback`、`aftersales_sla_rules`、`aftersales_tickets`、`aftersales_ticket_tasks`
- 依赖：common、`project/service`、`notification`
- 被依赖：`dashboard`、`orgchart`
- 前端：`aftersales/AftersalesView`、`aftersales/TicketsPanel`、`aftersales/TicketDrawer`

### notification（通知）
- 关键文件：`service.js`、`events.js`、`routes.js`
- 拥有表：`notifications`
- 依赖：common（http、mailer）
- 被依赖：几乎所有域（发通知/邮件）
- 前端：`notification/NotificationsView`

### agent（移动端聚合）
- 关键文件：`service.js`、`routes.js`
- 拥有表：无（聚合其他域数据）
- 依赖：`project`、`finance`、`inventory`、`sales`、`notification`、common
- 前端：无独立页面（移动端复用）

### orgchart（组织架构 / 工程看板）
- 关键文件：`service.js`、`routes.js`
- 拥有表：无（读 users / stores / tickets）
- 依赖：common、`project/lead-prospect-stats`、`aftersales/ticket-service`、`notification/events`
- 前端：`engineering/EngineeringKanbanView`（工程看板）

### common（横切共享）
- 关键文件：`db.js`、`http.js`、`scope.js`、`auth.js`、`permissions.js`、`audit.js`、`files.js`、`codes.js`、`phone.js`、`mailer.js`、`distributed-lock.js`、`productAvailability.js`、`scheduled-jobs.js`、`routes.js`
- 拥有表：`files`、`audit_logs`、`scheduled_job_logs`
- 说明：所有域都依赖 common；`scheduled-jobs.js` 反向依赖多个业务域（定时跑佣金/目标/模拟器生命周期），是横切调度器
- API：`/health`、`/audit-logs`、`/files`

### dashboard（首页看板，无独立路由）
- 关键文件：`service.js`（被 `project/routes.js` 的 `/pv/api/erp/project/dashboard` 调用）
- 拥有表：无（聚合）
- 依赖：`project`、`sales`、`finance`、`inventory`、`aftersales`、`targets`、`project/lead-prospect-stats`、common
- 前端：`DashboardView`

---

## 2. 跨域依赖矩阵（谁 require 谁）

> 只列**非 common** 的业务域依赖。`common` 被所有域依赖，省略。箭头 A → B 表示 A 的代码 require 了 B。

| 域 | 依赖的其他域 | 被哪些域依赖 |
|----|--------------|--------------|
| auth | — | common/permissions |
| master | — | （数据级被引用，无代码依赖） |
| pdm | sales-pricing | project, sales, inventory, approvals, sales-pricing, procurement, order-simulator |
| supplier | procurement-cost | （数据级） |
| **project** | pdm; (routes) finance, inventory, dashboard, notification | sales, finance, inventory, aftersales, agent, approvals, dashboard, orgchart, targets, common/scheduled-jobs |
| targets | project(commission, transfer), notification | approvals, dashboard |
| approvals | project(x5), inventory, pdm, targets, notification | （被前端直接调） |
| sales | project(x2), finance, pdm, inventory, promotions | dashboard, agent |
| sales-pricing | pdm, promotions, notification | order-simulator, procurement-cost, pdm |
| promotions | — | order-simulator, sales, project(refund), sales-pricing |
| order-simulator | promotions, sales-pricing, notification | common/scheduled-jobs |
| procurement | notification, procurement-cost | （前端） |
| procurement-cost | sales-pricing | supplier, procurement |
| inventory | project, finance, pdm | sales, approvals, agent, project(routes), dashboard |
| finance | project(x3) | sales, inventory, agent, project(routes), dashboard |
| aftersales | project, notification | dashboard, orgchart |
| notification | — | 几乎所有域 |
| agent | project, finance, inventory, sales, notification | （移动端） |
| orgchart | project(lead-prospect-stats), aftersales, notification | （前端） |
| dashboard | project, sales, finance, inventory, aftersales, targets, project(lead-prospect-stats) | project(routes) |

### 核心耦合簇（切微服务的重点）
```
        ┌───────────────────────────────────┐
        │           project (中心)           │
        │  ┌─────────┐  ┌──────────┐         │
   ┌────│  │ CRM(客/线/商机) │  │ 佣金/退款  │────┐
   │    │  └─────────┘  └──────────┘         │    │
   ▼    └──────┬───────────┬──────────┬──────┘    ▼
 sales ───────►│           │          │◄──────── inventory
   │    ┌───────▼───┐  ┌────▼────┐  ┌──▼────────┐   │
   └───►│  finance   │  │  pdm    │  │ promotion │◄──┘
        └───────────┘  └─────────┘  └───────────┘
```
- `project ↔ finance`：finance/service require project；project/routes require finance。**循环**（但在路由层，不在 service 层，尚可接受）。
- `project ↔ inventory`：同上，循环在路由层。
- `sales → project + finance + inventory + pdm + promotions`：sales 是交易编排者，依赖面最广。
- `pdm ↔ sales-pricing`：pdm 改产品联动售价；sales-pricing 读产品。**双向**。

---

## 3. 边界问题与改进建议（切微服务前先修）

1. **`project` 域内部文件被外部直接 require**（最严重）：
   - `approvals` 直接 require `project/prospect-service`、`project/transfer-service`、`project/unbound-project-service`、`project/refund-service`；
   - `finance` 直接 require `project/commission-service`、`project/settlement-rules`；
   - `targets` 直接 require `project/commission-service`、`project/transfer-service`；
   - `dashboard` / `orgchart` 直接 require `project/lead-prospect-stats`。
   - 风险：外部依赖了 project 的**内部文件路径**，将来拆分时这些路径会失效。
   - 修法：为 `project` 增加公共门面 `src/project/index.js`，统一 re-export 对外服务；外部只 `require('../project')`。本次已落地（见 `src/project/index.js`）。

2. **`common/permissions.js` 反向 require `auth/service`**：横切层依赖业务层，方向反了。应把 `ROLES` 常量下沉到 common 或独立 `constants.js`。

3. **`common/scheduled-jobs.js` 依赖 4 个业务域**：定时任务是横切调度，但实现里直接 require 业务 service。将来拆分时调度器需要改为事件驱动或 RPC 调用。

4. **`pdm ↔ sales-pricing` 双向依赖**：pdm 改产品时调 sales-pricing 写售价，sales-pricing 又读 pdm 产品。应改为单向（pdm 发事件，sales-pricing 订阅）或抽出 `product-pricing` 独立域。

5. **`targets` / `sales-pricing` / `procurement-cost` URL 挂在别的域前缀下**：逻辑上是独立域，但 API 路径嵌套在 `project` / `sales` / `procurement` 下。拆分网关路由时要注意。

---

## 4. 测试覆盖现状（`apps/backend/test/`）

| 测试目录 | 覆盖域 | 备注 |
|----------|--------|------|
| `aftersales/` | 售后工单默认负责人 | |
| `auth/` | 多门店角色 | |
| `commission/` | 佣金计算、规则策略 | 42/42（`test:commission`） |
| `order-simulator/` | 模拟器策略、项目定价 | |
| `orgchart/` | 看板权限、组织架构 | |
| `pdm/` | 产品可售、上下架 | |
| `pricing/` | 定价入口与库存联动 | |
| `procurement/` | 属性、逻辑、路由、服务 | |
| `project/` | 线索商机统计、推荐人、退款佣金、结算规则、阶段阻塞 | |
| `sales-pricing/` | 报价服务、服务定价 | |
| `sales-rules/` | 销售规则 | 95/95（`test:rules`） |
| `targets/` | 目标规则 | |

> 测试基线：`npm run test:rules` = **95/95**，`npm run test:commission` = **42/42**。改任何域后先跑对应子集，再全量回归。
