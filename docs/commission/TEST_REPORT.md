# 销售提成模块 V2 测试报告

- 测试日期：2026-12-24
- 版本：`dev` / `main` 提交（提成 V2：商机聚合结算 + 店长到账提成）
- 测试人：AI 辅助开发 + 生产环境真实数据集成验证
- 结论：**核心单元测试 26/26 通过；生产容器内复跑 26/26 通过；生产 API + 数据库集成用例全部符合预期；PC/手机端页面验证通过。无阻塞性缺陷。**

## 1. 单元测试（计算核心，全量边界）

- 文件：`apps/backend/test/commission/commission-calc.test.js`
- 运行：`node --test apps/backend/test/commission/commission-calc.test.js`
- 结果：**tests 26 / pass 26 / fail 0**
- 生产容器内复跑：`docker compose exec -T backend node --test test/commission/commission-calc.test.js` → **26 / 26 / 0**

覆盖场景与结果：

| # | 场景 | 期望 | 结果 |
|---|---|---|---|
| 1 | 默认比例常量 | 商机 2.1% / 线索 0.4% / 店长 2.5% | PASS |
| 2 | cancelled 作废订单 | 整单 0，`order_cancelled` | PASS |
| 3 | draft 未确认订单 | 不计提，`order_draft_unconfirmed` | PASS |
| 4 | 已确认无退款 | 全额计入 | PASS |
| 5 | 部分退款 800/退 200 | 计入 600，`partial_refund` | PASS |
| 6 | 全额退款 500/退 500 | 0，`fully_refunded` | PASS |
| 7 | 退款超额 300/退 350 | 钳制为退款 300、计入 0，无负数 | PASS |
| 8 | 1 项目 + 2 零售（1000/500/300） | 合计 1800；owner 37.80；lead 7.20；计数 1/2/3 | PASS |
| 9 | 线索缺失 | 线索提成 0，商机提成仍为 21（隔离性） | PASS |
| 10 | 同一人兼两个角色 | 两笔独立 21 + 4 = 25，不合并 | PASS |
| 11 | 零金额订单 | 不影响合计与计数 | PASS |
| 12 | 多单叠加舍入 33.33×3=99.99 | owner 2.10、lead 0.40 | PASS |
| 13 | 跨月订单（10/11/12 月） | 全部并入同一结算 1800，规则月份取结算月 | PASS |
| 14 | 作废 2000 + 部分退款 200 + 正常 400 | 合计 1000；排除额 2200；owner 21；lead 4 | PASS |
| 15 | 全部作废/全额退款 | 两项提成为 0，无负金额 | PASS |
| 16 | 比例配置为 0 | 两类提成均为 0 | PASS |
| 17 | 规则改前 2.1/0.4 vs 改后 3/1 | 10000 基数：210/40 与 300/100；旧结果不变（快照不可变） | PASS |
| 18 | 计算日志结构 | 5 个步骤 + 公式 `1000 × 2.1%` + 最终值 + 时间戳 | PASS |
| 19 | 规则快照字段 | 含三项新比例与 snapshot_at | PASS |
| 20 | 店长收款 1000+250.5+49.5 | 1300 × 2.5% = 32.50 | PASS |
| 21 | 店长无收款 | 0 笔 / 0 元 / 提成 0 | PASS |
| 22 | 店长自定义比例 3% | 10000 → 300 | PASS |
| 23 | 退款仅审计不冲减店长基数 | receipt_total=1000、refund_total=300、提成 25 | PASS |
| 24 | 店长浮点舍入 0.1+0.2 | 0.30 × 2.5% = 0.01 | PASS |
| 25 | 店长计算日志 | 汇总步骤 + `2000 × 2.5%` = 50 | PASS |
| 26 | round2 非法输入 | abc/null → 0；2.345 → 2.35 | PASS |

> 说明：仓库既有 `apps/backend/test/pdm/*` 等测试依赖本地 MySQL（127.0.0.1:3306），
> 本次开发环境未启动本地数据库，未在本机执行；这些用例与本次改动文件无交集。
> 与本次改动相关的服务模块已通过 `node -e require(...)` 加载检查，生产容器内核心测试全部通过。

## 2. 生产环境集成验证（真实 MySQL + 真实 API）

部署：迁移 `113_prospect_commission_v2.sql` 随 backend 容器启动自动执行成功，
`schema_migrations` 留痕，新增表 `prospect_order_links`、`prospect_commission_settlements`、
`manager_commission_snapshots`、`commission_calc_runs` 与 `commission_rules` 三个比例列均存在。

### 2.1 只读链路

- `GET /project/commission-rules?rule_month=2026-12` 返回新字段
  `owner_commission_rate=2.10 / lead_commission_rate=0.40 / manager_receipt_rate=2.50`（含门店已有规则行）。
- `GET /project/commission-settlements`、`GET /project/manager-commissions` 空表分页结构正确（200）。
- 未携带 Token 访问返回 401（沿用全局鉴权）。

### 2.2 构造数据端到端（固定 990xxx 测试数据，验证后已全部清理）

构造：商机 990901（归属人 66）+ 线索 990701（提供人 66，已转化）+
项目订单 990101（1000）+ 零售订单 990102（500）、990103（300，完成退款 100）、
990104（2000，cancelled）+ 已确认收款 990401（1300，2026-12）。

1. `POST /project/commission-settlements {prospect_id:990901}`：
   - 映射同步 4 单：`1 project + 3 retail`，无冲突；
   - 订单级金额：1000 / 500 / 200（partial_refund）/ 0（order_cancelled）；
   - **有效合计 gross = 1700.00**，退款汇总 100，排除额 2100；
   - **商机归属人提成 = 35.70（1700×2.1%）**；
   - **线索归属人提成 = 6.80（1700×0.4%，eligible=true）**；
   - 数据库行与 API 返回完全一致，订单/规则/日志 JSON 快照完整。
2. `POST /project/commission-settlements/run-month {rule_month:'2026-12', store_id:3}`：
   - 批量执行成功，`commission_calc_runs` 写入 success 批次与 totals；
   - 店长快照：收款 **1 笔 / 1300.00 / 比例 2.50 → 32.50**；
   - 重复执行生成 version=2，v1 自动置 `superseded`（版本化不可变验证通过）。
3. 清理：删除全部 990xxx 业务数据、映射、结算/店长快照与批次日志；
   复核 `prospects/sales_orders/prospect_commission_settlements/manager_commission_snapshots/prospect_order_links`
   测试残留均为 0（生产未遗留测试数据）。

## 3. 前端端到端验证（https://www.heitu.tech/erp/commissions）

### PC 1440×900（浏览器自动化 + 人工截图复核）

- 页面出现「订单提成（逐单计提）」「商机结算（聚合提成）」双 Tab，默认 Tab 内容与原功能一致；
- 商机结算 Tab：月份/门店筛选、「生成 / 重算当月结算」、查询、商机结算快照表、店长到账提成表均正常，
  空数据展示「暂无数据」，表格内部横向滚动、操作列固定，无页面级横向溢出；
- 月度规则弹窗包含三个新字段且回显 2.10 / 0.40 / 2.50，未保存关闭不产生变更；
- Console 无错误，`/commission-settlements`、`/manager-commissions`、`/commission-rules` 等 6 个请求全部 200。

### 手机 390×844（Chrome CDP 设备模拟截图）

- 无页面级横向溢出（`scrollWidth-clientWidth=0`）；
- 筛选控件纵向铺满、提示文案自动换行；
- 快照表在卡片内横向滚动查看列；规则弹窗 4 个比例字段（含原有团队比例与 3 个新比例）完整、布局堆叠工整。

## 4. 缺陷与处理

| 问题 | 级别 | 状态 |
|---|---|---|
| 初版测试中退款额仅支持第二参数传入，直接挂在订单对象上的用例失败 | 低（测试/健壮性） | 已修复：`orderEffectiveAmount` 兼容 `order.refunded_amount`，回归 26/26 |
| 测试用例排除额算术期望误写（2000+200=2200 误写 1400） | 测试用例 | 已更正 |
| 生产无真实商机绑定订单，无法用真实数据演示非零结算 | 数据现状 | 已用隔离测试数据完成全链路验证并清理；业务产生真实绑定后即可直接使用 |

## 5. 交付物清单

- 迁移：`apps/backend/database/migrations/113_prospect_commission_v2.sql`
- 计算核心：`apps/backend/src/project/commission-calc.js`
- 结算服务：`apps/backend/src/project/prospect-commission-service.js`
- 规则/路由：`commission-service.js`、`routes.js`
- 前端：`apps/frontend/src/views/sales/CommissionsView.vue`
- 测试：`apps/backend/test/commission/commission-calc.test.js`
- 文档：`docs/commission/COMMISSION_V2_DESIGN.md`、`API.md`、`OPERATIONS.md`、`TEST_REPORT.md`
