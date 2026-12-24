# 销售提成计算模块 V2 技术设计（商机聚合 + 店长到账提成）

> 版本：v2（增量层，与 V1 逐单提成引擎并存）
> 落地提交：见 `main` 分支 2026-12-24 提成模块提交
> 关联迁移：`apps/backend/database/migrations/113_prospect_commission_v2.sql`

## 1. 背景与业务口径

一个商机（prospect）可以同时关联：

- **1 个项目订单**（光伏项目合同订单，来源 `projects.sales_order_id`）；
- **N 个零售订单**（门店零售开单，来源 `sales_orders.prospect_id`）。

提成 V2 以**商机**为结算单元：

1. 汇总该商机全部关联订单的**有效合计金额**；
2. 基于同一合计，分别、独立计算：
   - **商机归属人提成** = 有效合计 × `owner_commission_rate`（默认 **2.1%**，归 `prospects.owner_user_id`）；
   - **线索归属人提成** = 有效合计 × `lead_commission_rate`（默认 **0.4%**，归线索归属人）。
     业务上线后「线索跟进负责人 = 创建人 = 线索提供者」为同一角色，系统统一取
     `leads.provider_user_id`（迁移 070 已回填为创建人，移交留痕也更新该字段），
     线索必须已转化为商机（存在 `prospects` 行且 `lead_id` 非空）才具备领取资格；
3. **店长个人提成** = 门店当月**实际到账客户付款总额** × `manager_receipt_rate`（默认 **2.5%**）。
   到账口径：`receipts.status='confirmed'`，月份按
   `DATE_FORMAT(COALESCE(received_at, DATE(confirmed_at), DATE(created_at)), '%Y-%m')` 归属，
   门店按 `COALESCE(receivables.store_id, projects.store_id, sales_orders.store_id)` 归属
   （收款单本身无门店字段）。

### 1.1 有效金额口径（边界规则）

| 订单/单据状态 | 处理 |
|---|---|
| `sales_orders.status='cancelled'`（作废/取消） | 整单计 0，标记 `order_cancelled` |
| `sales_orders.status='draft'`（未确认） | 不计提，标记 `order_draft_unconfirmed` |
| 已完成退款 `customer_refunds.status='completed'` | 按订单汇总退款额，从订单总额中扣减；部分退款按余额计入，全额退款计 0（`fully_refunded`/`partial_refund`），退款额钳制不产生负数 |
| 零金额订单 | 保留行，计入订单数，不影响合计 |
| 跨月订单 | 计算层不按订单月份切片，同一商机的全部订单（含跨月）并入该商机的结算单；月份归属由结算单 `rule_month`（选用的规则版本）决定 |

> 店长到账提成按**已确认收款总额**计提；当月已完成退款 (`customer_refunds`) 单独汇总写入快照
> `refund_total` 供审计列示，不冲减到账基数（与需求「按实际到账客户付款总金额」字面口径一致）。

## 2. 与 V1 引擎的关系（兼容策略）

V1（`project/commission-service.js`）在**订单确认时逐单计提**到 `commission_records`，
含提供人/跟进人拆分、退款比例冲正、店长仲裁等能力，生产已有数据。

V2 采用**新增结算层、不替换 V1** 的策略：

- V1 表、接口、页面（提成与成交量 →「订单提成（逐单计提）」Tab）完全保留；
- V2 新增映射表、商机结算快照、店长快照与计算批次日志，位于
  「提成与成交量 →「商机结算（聚合提成）」Tab；
- 规则表 `commission_rules` 增加 3 个比例列，V1 字段（`commission_rate`、
  `provider_share_pct`、`team_commission_rate`）语义不变；
- 历史结算快照**版本化、不可变**：重算生成 `version+1` 新行并把旧行置为 `superseded`，
  旧行的 `rule_snapshot_json / order_snapshot_json / calc_log_json` 永久保留；
  管理员修改比例只影响之后生成的新版本，不回写历史。

## 3. 数据模型（迁移 113）

| 表 | 作用 | 关键约束 |
|---|---|---|
| `prospect_order_links` | 商机↔订单权威映射 | `uk_pol_order(order_id)` 订单唯一归属一个商机；生成列 `project_prospect_id` + `uk_pol_one_project` 保证每商机最多 1 个 `project` 订单；零售订单数量不限 |
| `prospect_commission_settlements` | 商机提成结算快照（版本化） | `uk(prospect_id, rule_month, version)`；含金额、两类人、比例、订单/规则/日志三个 JSON |
| `manager_commission_snapshots` | 店长月度到账提成快照（版本化） | `uk(store_id, rule_month, manager_user_id, version)`；含收款/退款汇总与 JSON 快照 |
| `commission_calc_runs` | 批量计算批次审计 | 记录 `run_type/rule_month/store_id/操作人/入参/结果/错误` |
| `commission_rules` 扩展 | 新增 3 比例 | `owner_commission_rate DEFAULT 2.10`、`lead_commission_rate DEFAULT 0.40`、`manager_receipt_rate DEFAULT 2.50` |

迁移同时把存量 `projects.prospect_id + projects.sales_order_id` 与
`sales_orders.prospect_id` 幂等回填到映射表（`INSERT IGNORE`，重复执行安全）。

## 4. 代码结构

- 纯计算核心（无 DB 依赖，可单测）：
  `apps/backend/src/project/commission-calc.js`
  - `orderEffectiveAmount(order, refundedAmount?)`
  - `computeProspectSettlement({prospect, lead, orders, rule})`
  - `computeManagerCommission({receipts, refund_total, rate, rule_month})`
  - `buildRuleSnapshot(rule)` / `round2` / `rateOf`
- DB 编排服务：
  `apps/backend/src/project/prospect-commission-service.js`
  - 映射：`listOrderLinks / createOrderLink / removeOrderLink / syncProspectLinks`
  - 商机结算：`previewSettlement / settleProspect / listSettlements / getSettlement`
  - 店长提成：`managerReceiptBase / settleManager / listManagerCommissions`
  - 月度批量：`runMonth`（逐商机、逐门店隔离错误并记录）
- 规则扩展：`commission-service.js` 的 `getRule / putRule` 支持三个新比例（0–100 校验）。
- 路由：`apps/backend/src/project/routes.js`（见 [API.md](./API.md)）。
- 前端：`apps/frontend/src/views/sales/CommissionsView.vue` 双 Tab + 规则弹窗新字段 + 结算明细抽屉（订单快照表 + 时间线计算日志 + 规则快照折叠面板）。

## 5. 一致性与完整性机制

1. **数据层约束**：订单唯一归属、项目订单每商机唯一（MySQL 生成列唯一索引）；
2. **服务层校验**：商机/订单存在性、门店一致（`order_store_mismatch`/`cross_store_forbidden`）、
   重复关联、项目订单重复、比例区间、月份格式；
3. **幂等同步**：`syncProspectLinks` 补齐业务绑定但映射缺失的订单；已归属其他商机的订单不抢占，
   返回 `conflicts` 由店长/管理员处理；
4. **事务**：映射写入、结算快照+旧版本失效+审计记录均在 `withTransaction` 内；
5. **可追溯**：每条结算保存逐单金额、退款、排除原因、分步公式（`gross × rate% = result`）、
   规则版本快照与操作人；批量执行写 `commission_calc_runs`；
6. **权限**：查询对 `store_manager/store_clerk` 开放（服务层强制非管理员限定本店）；
   映射变更、结算生成、月度批量仅 `store_manager/admin`，规则写仅 `admin`。

## 6. 测试

- 纯函数单元测试：`apps/backend/test/commission/commission-calc.test.js`（26 用例，`node --test`），
  覆盖多类型订单组合、三角色独立计算、到账统计、零金额/多单舍入/跨月/作废/退款、
  规则改前后快照一致性、审计日志结构。
- 报告：[TEST_REPORT.md](./TEST_REPORT.md)。
- 集成验证：迁移在生产容器启动时自动执行；通过线上 API + 浏览器 PC/手机视口完成端到端验证。

## 7. 已知边界与后续建议

- 店长若同一门店存在多个 `active` 的 `store_manager` 账号，当前会为每位店长生成一份全额到账提成快照；
  正常组织为一店一店长，多店长场景需业务确认是否按比例分配。
- V1 逐单引擎与 V2 商机结算层并行存在，页面分 Tab 展示；后续若确认全面切换到商机口径，
  可再安排 V1 下线与历史数据归并（当前按兼容策略不做破坏性变更）。
