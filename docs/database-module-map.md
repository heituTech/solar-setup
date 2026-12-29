# Solar ERP 数据库表模块归属地图

> 数据来源：UAT 实库 `SHOW TABLES`（118 张表，含 `schema_migrations`）+ 迁移文件 `apps/backend/database/migrations/001..135` + `information_schema` 外键/列元数据。
>
> 目标：将来切微服务时，**每张表都有明确的归属域**，跨域引用一目了然，避免拆库时不知道哪张表该跟谁走。

---

## 0. 关键结论（先看这个）

1. **全库只有 10 条数据库级外键约束**（`information_schema.KEY_COLUMN_USAGE`），全部集中在 `pdm ↔ procurement ↔ sales-pricing` 的产品参数/报价链。其余表间关系全是**应用层软引用**（`*_id` 列，无 FK）。
   - 好处：拆库时不会被 FK 级联卡住。
   - 代价：没有数据库级一致性保障，拆成微服务后必须自己处理引用完整性和数据同步。

2. **`users` 和 `stores` 被全库引用**（几乎每张表都有 `created_by` / `store_id` / `owner_user_id`）。这是最大的全局耦合点 —— 拆分第一步必须先把 IAM（users/stores/permissions）独立成服务，并给其他服务提供用户/门店的只读副本或查询 API。

3. **`products` 被 15+ 张表引用**（sales/inventory/project/procurement/aftersales 都存 `product_id`）。产品主数据（pdm）是**最适合最先拆出的微服务**，但所有引用方需要产品缓存。

4. **`projects` 被 25+ 张表引用**，是系统的中心聚合根。project 域应**最后拆**或作为"核心交易域"长期保留。

5. 迁移 `001_init.sql` 一次性建了 30+ 张表（覆盖 users/stores/products/sales_orders/projects/finance/inventory 等），这些表的归属按**当前语义**划分，不是按迁移文件划分。

---

## 1. 表按域分组清单

> 迁移列 = 首次建表的迁移文件编号。括号内是后续修改该表的迁移。

### 1.1 auth（认证 / IAM）— 7 张
| 表 | 迁移 | 说明 |
|----|------|------|
| `users` | 001 | 用户 |
| `permissions` | 023 | 权限项 |
| `role_permissions` | 023 | 角色-权限关联 |
| `user_stores` | 057 | 用户-门店范围（多门店） |
| `login_codes` | 006 | 登录验证码 |
| `register_codes` | 007 | 注册码 |
| `user_delete_codes` | 005 | 注销验证码 |

### 1.2 master（主数据）— 4 张
| 表 | 迁移 | 说明 |
|----|------|------|
| `stores` | 001 | 门店 |
| `engineers` | 001 | 工程师档案（关联 users） |
| `crews` | 001 | 施工队 |
| `sys_sequences` | 001 | 单号序列 |

### 1.3 pdm（产品主数据）— 8 张
| 表 | 迁移 | 说明 |
|----|------|------|
| `products` | 001 | 产品（逆变器/组件/电池等） |
| `product_bom_items` | 003 | 产品 BOM（套餐→组件） |
| `product_categories` | 109 | 产品分类 |
| `product_parameter_definitions` | 109 | 参数定义 EAV |
| `category_parameter_templates` | 109 | 分类参数模板 |
| `product_parameter_values` | 109 | 产品参数值 |
| `package_publish_requests` | 090 | 套餐发布审批 |
| （产品上下架/价格字段） | 024/096/133 | 迁移加列，不新建表 |

### 1.4 supplier（供应商）— 2 张
| 表 | 迁移 | 说明 |
|----|------|------|
| `suppliers` | 001 | 供应商 |
| `supplier_price_requests` | 091 | 供应商价格变更申请 |

### 1.5 project / CRM（客户线索商机）— 18 张
| 表 | 迁移 | 说明 |
|----|------|------|
| `customers` | 001 | 客户 |
| `customer_levels` | 042 | 客户等级 |
| `customer_delete_requests` | 027/041 | 客户删除申请 |
| `customer_level_change_requests` | 047 | 客户等级变更审批 |
| `customer_owner_change_requests` | 047 | 客户负责人变更审批 |
| `customer_refunds` | 062/131 | 客户退款 |
| `leads` | 042 | 线索 |
| `lead_followups` | 042 | 线索跟进 |
| `lead_claim_requests` | 055 | 线索认领申请 |
| `lead_duplicate_arbitrations` | 064 | 线索重复仲裁 |
| `lead_transfers` | 070 | 线索转移 |
| `prospects` | 061 | 商机 |
| `prospect_levels` | 067 | 商机等级 |
| `prospect_loss_requests` | 114 | 商机丢单申请 |
| `prospect_conversion_requests` | 132 | 商机转化申请 |
| `prospect_order_links` | 113 | 商机-订单关联 |
| `ownership_transfer_requests` | 119 | 所有权转移（客/线/商机） |
| `project_create_requests` | 119 | 项目创建申请 |

### 1.6 project / 佣金结算 — 9 张
| 表 | 迁移 | 说明 |
|----|------|------|
| `commission_rules` | 070 | 佣金规则 |
| `commission_records` | 070 | 佣金记录 |
| `commission_adjustments` | 070 | 佣金调整 |
| `commission_rule_policies` | 115 | 佣金规则策略 |
| `commission_calc_runs` | 113 | 佣金计算批次 |
| `commission_month_locks` | 131 | 佣金月度锁 |
| `commission_refund_adjustments` | 131 | 退款佣金冲回 |
| `prospect_commission_settlements` | 113 | 商机佣金结算 |
| `manager_commission_snapshots` | 113 | 经理佣金快照 |

### 1.7 project / 工程交付 — 27 张
| 表 | 迁移 | 说明 |
|----|------|------|
| `projects` | 001 | 项目主表 |
| `project_engineers` | 058 | 项目-工程师 |
| `project_survey_appointments` | 073 | 勘测预约 |
| `project_solution_confirmations` | 073 | 方案确认 |
| `electrical_quotes` / `electrical_quote_items` | 073 | 电气报价 |
| `structural_quotes` / `structural_quote_items` | 056 | 结构报价 |
| `project_construction_preparations` | 073 | 施工准备 |
| `project_assembly_tasks` | 073 | 组装任务 |
| `project_commissioning_checks` | 073 | 并网检查 |
| `project_requirement_sheets` | 074 | 需求单 |
| `project_compliance_checks` | 074 | 合规检查 |
| `project_safety_briefings` | 074 | 安全交底 |
| `project_change_orders` | 074 | 变更单 |
| `project_followups` | 074 | 项目跟进 |
| `project_customer_trainings` | 073 | 客户培训 |
| `project_stage_controls` | 075 | 阶段流转控制 |
| `project_packages` | 099 | 项目套餐 |
| `surveys` | 001 | 勘测记录 |
| `quotes` | 001 | 项目报价（⚠ 与 procurement.dealer_quotes 不同） |
| `contracts` | 001 | 合同 |
| `payment_plans` | 001 | 付款计划 |
| `constructions` / `construction_logs` | 001 | 施工 / 施工日志 |
| `acceptances` | 001 | 验收 |
| `warranties` | 001 | 保修 |
| `project_costs` | 001 | 项目成本 |
| `tools` / `tool_loans` | 073 | 工具 / 工具借用 |

### 1.8 targets（目标绩效）— 8 张
| 表 | 迁移 | 说明 |
|----|------|------|
| `store_monthly_targets` | 048 | 门店月度目标 |
| `staff_monthly_targets` | 053 | 员工月度目标 |
| `customer_conversion_rules` | 048 | 客户转化规则 |
| `business_status_rules` | 048 | 业务状态规则 |
| `equivalent_settings` | 050 | 等效业绩设置 |
| `staff_target_change_requests` | 124 | 员工目标变更申请 |
| `sales_performance_cases` | 124 | 绩效案例 |
| `sales_performance_case_events` | 124 | 绩效案例事件 |

### 1.9 approvals（审批中心）— 1 张
| 表 | 迁移 | 说明 |
|----|------|------|
| `approval_flows` | 054 | 审批流定义与实例 |

> 注：各类审批申请表（lead_claim_requests、customer_refunds、staff_target_change_requests 等）散落在各业务域，`approval_flows` 只是通用审批流引擎。

### 1.10 sales（销售订单）— 2 张
| 表 | 迁移 | 说明 |
|----|------|------|
| `sales_orders` | 001 | 销售订单 |
| `sales_order_items` | 001 | 销售订单明细 |

### 1.11 sales-pricing（售价）— 2 张
| 表 | 迁移 | 说明 |
|----|------|------|
| `sales_product_pricing` | 111 | 产品售价 |
| `sales_margin_default_rules` | 133 | 零售毛利率默认规则 |

### 1.12 promotions（促销）— 2 张
| 表 | 迁移 | 说明 |
|----|------|------|
| `promotions` | 106 | 促销活动 |
| `promotion_logs` | 106 | 促销日志（含退款冲回） |

### 1.13 order-simulator（订单模拟器）— 3 张
| 表 | 迁移 | 说明 |
|----|------|------|
| `order_simulations` | 107/135 | 模拟单 |
| `order_simulation_items` | 107 | 模拟单明细 |
| `order_simulation_operation_logs` | 135 | 模拟器操作日志 |

### 1.14 procurement（采购）— 5 张
| 表 | 迁移 | 说明 |
|----|------|------|
| `dealer_quotes` | 110 | 经销商报价 |
| `quote_approvals` | 110 | 报价审批 |
| `procurement_change_logs` | 110 | 采购变更日志 |
| `procurement_idempotency` | 110 | 采购幂等键 |
| `procurement_product_attributes` | 112 | 采购产品属性 |

### 1.15 inventory（库存）— 7 张
| 表 | 迁移 | 说明 |
|----|------|------|
| `stocks` | 001 | 库存 |
| `stock_movements` | 001 | 库存流水 |
| `material_issues` / `material_issue_items` | 001 | 领料 / 领料明细 |
| `material_returns` | 001 | 退料 |
| （tools/tool_loans 见 project 工程交付） | 073 | 归属 project |

### 1.16 finance（财务）— 2 张
| 表 | 迁移 | 说明 |
|----|------|------|
| `receivables` | 001 | 应收 |
| `receipts` | 001 | 收款 |

### 1.17 aftersales（售后）— 8 张
| 表 | 迁移 | 说明 |
|----|------|------|
| `service_requests` | 002 | 服务请求 |
| `service_orders` | 002 | 服务单 |
| `service_visits` | 002 | 服务上门 |
| `warranty_claims` | 002 | 保修索赔 |
| `service_feedback` | 002 | 服务反馈 |
| `aftersales_sla_rules` | 116 | 售后 SLA 规则 |
| `aftersales_tickets` | 116 | 售后工单 |
| `aftersales_ticket_tasks` | 116 | 工单任务 |

### 1.18 notification（通知）— 1 张
| 表 | 迁移 | 说明 |
|----|------|------|
| `notifications` | 001 | 站内通知 |

### 1.19 common（横切）— 3 张
| 表 | 迁移 | 说明 |
|----|------|------|
| `files` | 001 | 文件元数据 |
| `audit_logs` | 001 | 审计日志 |
| `scheduled_job_logs` | 115 | 定时任务日志 |

### 1.20 meta — 1 张
| 表 | 说明 |
|----|------|
| `schema_migrations` | 迁移版本记录（service-kit 维护） |

---

## 2. 跨域引用矩阵（软引用 `*_id`）

> 行 = 被引用的表（归属域），列 = 引用它的其他域。这是拆微服务时的**边界摩擦点**。

### 2.1 全局高频引用（每张表几乎都有）
| 被引用表 | 归属域 | 引用列示例 | 影响范围 |
|----------|--------|-----------|----------|
| `users` | auth | `created_by`、`owner_user_id`、`sales_user_id`、`assignee_user_id`、`reviewed_by`、`operator_id`、`manager_user_id`、`provider_user_id`... | 全库 ~60 张表 |
| `stores` | master | `store_id` | 全库 ~40 张表 |

→ **拆分之战必先立 IAM**：users / stores / permissions 必须先独立，并提供用户信息查询 + 门店范围校验的公共能力。其余服务本地可缓存用户/门店的只读快照。

### 2.2 主数据引用（products / suppliers）
| 被引用表 | 归属域 | 引用方（域→表） |
|----------|--------|----------------|
| `products` | pdm | pdm→product_bom_items / product_parameter_values；sales→sales_order_items；sales-pricing→sales_product_pricing；inventory→stocks / stock_movements / material_issue_items；project→electrical_quote_items / structural_quote_items / project_solution_confirmations / surveys(ac/dc_cable)；procurement→dealer_quotes / procurement_product_attributes；order-simulator→order_simulation_items；supplier→supplier_price_requests / package_publish_requests |
| `suppliers` | supplier | pdm→products(supplier_id)；procurement→dealer_quotes / quote_approvals / procurement_change_logs；supplier→supplier_price_requests；auth→users(supplier_id) |

→ `products` 是**第二大耦合点**。建议先拆 pdm 为产品主数据服务，引用方通过产品 API 或本地缓存取值。注意 `products.supplier_id` 又跨到 supplier 域。

### 2.3 交易核心引用（projects / sales_orders / customers）
| 被引用表 | 归属域 | 引用方（域→表） |
|----------|--------|----------------|
| `projects` | project | project→几乎所有 project_* 表；finance→receivables / receipts；inventory→material_issues / material_returns；aftersales→service_requests / service_orders / service_feedback / warranty_claims；promotions→promotion_logs；project→surveys / quotes / contracts / payment_plans / constructions / warranties / project_costs / tool_loans |
| `sales_orders` | sales | aftersales→aftersales_tickets / service_requests / service_orders / service_feedback / warranty_claims；finance→receipts；project→commission_records / project(sales_order_id)；promotions→promotion_logs；project→customer_refunds / prospect_order_links |
| `customers` | project/CRM | project→leads / prospects / customer_*；sales→sales_orders；project→projects；aftersales→service_requests / service_orders；promotions→promotion_logs；project→lead_duplicate_arbitrations / commission_records / prospect_conversion_requests |
| `leads` | project/CRM | project→lead_* 全系列；commission→commission_records / prospect_commission_settlements |
| `prospects` | project/CRM | project→projects / sales_orders / prospect_* ；project→customer_refunds / lead_duplicate_arbitrations |

→ `projects` 是**中心聚合根**，被 finance/inventory/aftersales/promotions 四个域引用。这些域拆出去后都需要查 project 信息 —— 要么 project 留核心、其他服务通过 API 查；要么做事件驱动的数据投影（project 发事件，下游维护本地只读副本）。

### 2.4 其他跨域引用
| 被引用表 | 归属域 | 引用方 |
|----------|--------|--------|
| `files` | common | project→acceptances / contracts / project_change_orders / project_compliance_checks / project_requirement_sheets / project_customer_trainings（各种 `*_file_id`） |
| `quotes` (project) | project | project→quotes（内部） |
| `dealer_quotes` (procurement) | procurement | procurement→quote_approvals / procurement_change_logs（内部 + 显式 FK） |
| `order_simulations` | order-simulator | order-simulator→items / operation_logs（内部） |
| `promotions` | promotions | promotions→promotion_logs（内部） |

---

## 3. 数据库级外键清单（仅 10 条，全部在 pdm/procurement/sales-pricing 链）

| 子表.列 → 父表.列 | 子表归属 | 父表归属 |
|-------------------|----------|----------|
| `category_parameter_templates.category_id` → `product_categories.id` | pdm | pdm |
| `category_parameter_templates.parameter_id` → `product_parameter_definitions.id` | pdm | pdm |
| `product_parameter_values.parameter_id` → `product_parameter_definitions.id` | pdm | pdm |
| `product_parameter_values.product_id` → `products.id` | pdm | pdm |
| `dealer_quotes.product_id` → `products.id` | procurement | pdm |
| `dealer_quotes.supplier_id` → `suppliers.id` | procurement | supplier |
| `procurement_product_attributes.product_id` → `products.id` | procurement | pdm |
| `quote_approvals.quote_id` → `dealer_quotes.id` | procurement | procurement |
| `quote_approvals.supplier_id` → `suppliers.id` | procurement | supplier |
| `sales_product_pricing.product_id` → `products.id` | sales-pricing | pdm |

→ 这 10 条 FK 意味着：**pdm / procurement / sales-pricing 三域在数据库层强绑定**，拆库时必须一起迁（或先删 FK 改应用层校验）。其余表无 FK，拆分自由度高。

---

## 4. 切分摩擦点优先级

按"拆这个域会牵动多少其他域"排序：

| 优先级 | 域 | 牵动面 | 建议 |
|--------|----|--------|------|
| P0（最先） | **auth + master**（users/stores/permissions） | 全库 | 先拆成 IAM 服务，提供 JWT 签发/校验、用户/门店查询。其余服务只存 user_id/store_id，不存用户详情 |
| P1 | **pdm + supplier**（products/suppliers） | 15+ 表引用 products | 拆成产品主数据服务。引用方加本地产品缓存（按 product_id 快照名称/价格/可售状态），失效靠事件 |
| P2 | **notification**（notifications） | 全库调用 | 拆成通知服务（站内信 + 邮件），其他服务通过事件/API 发通知。独立性高，代价小 |
| P3 | **aftersales** | 引用 projects/sales_orders | 可独立拆，但需查 project/order 信息 |
| P4 | **procurement + procurement-cost + sales-pricing** | 10 条 FK 绑定 + pdm | 与 pdm 一起处理；三者 URL 已嵌套，可合成"采购定价域" |
| P5 | **inventory / finance / targets** | 引用 projects/sales_orders | 中等耦合，需 project 只读视图 |
| P6（最后） | **project + sales + order-simulator + promotions + approvals + agent + dashboard** | project 是中心，sales 编排者 | 长期作为"核心交易域"保留为模块化单体；内部再按 §module-map 的子域逐步抽 |

> 详见 [microservice-split-plan.md](./microservice-split-plan.md)。
