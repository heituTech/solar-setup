# 提成 V2 接口说明（商机聚合结算 + 店长到账提成）

统一前缀：`/pv/api/erp`；鉴权：`Authorization: Bearer <token>`；错误沿用全局错误码
（`forbidden` / `store_required` / `cross_store_forbidden` / `*_required` / `*_not_found` 等）。
所有写操作均记录审计（`audit_logs`）或提成计算批次日志（`commission_calc_runs`）。

## 1. 规则配置（扩展现有接口）

### GET `/project/commission-rules?store_id=&rule_month=YYYY-MM`

返回 V1 全部字段及 V2 新增：

```json
{
  "store_id": 1,
  "rule_month": "2026-12",
  "mode": "split",
  "commission_rate": 2.5,
  "provider_share_pct": 16,
  "fixed_reward": 0,
  "team_commission_rate": 1,
  "owner_commission_rate": 2.1,
  "lead_commission_rate": 0.4,
  "manager_receipt_rate": 2.5,
  "can_edit": true,
  "read_only": false
}
```

### PUT `/project/commission-rules`（仅 admin；当前/未来月份可写，历史月份 409）

请求体在原有字段基础上增加（均为 0–100 的数值，缺省回落系统默认 2.1 / 0.4 / 2.5）：

```json
{
  "store_id": 1,
  "rule_month": "2026-12",
  "mode": "split",
  "commission_rate": 2.5,
  "provider_share_pct": 16,
  "fixed_reward": 0,
  "team_commission_rate": 1,
  "owner_commission_rate": 2.1,
  "lead_commission_rate": 0.4,
  "manager_receipt_rate": 2.5
}
```

比例修改即时对**新生成**的结算生效；已生成的历史快照保存各自 `rule_snapshot_json`，不被回改。

## 2. 商机 ↔ 订单映射

### GET `/project/prospects/:id/order-links`（storeTeam）

返回该商机的全部映射行（含订单号/状态/总额）。

### POST `/project/prospect-order-links`（store_manager / admin）

```json
{ "prospect_id": 12, "order_id": 345, "order_kind": "project" }
```

- `order_kind`：`project`（项目订单，每商机最多 1 个，重复返回 409 `project_order_already_linked`）
  或 `retail`（零售订单，可多个）；
- 订单已归属其他商机：409 `order_already_linked_to_other_prospect`；
- 商机与订单门店不一致：400 `order_store_mismatch`。

### DELETE `/project/prospect-order-links/:id`（store_manager / admin）

解除映射（不删除订单本身）。

## 3. 商机提成结算

### POST `/project/commission-settlements/preview`（storeTeam，不落库）

```json
{ "prospect_id": 12, "rule_month": "2026-12" }
```

返回映射同步结果、规则快照与完整计算结构（逐单金额、两类提成、分步日志）。

### POST `/project/commission-settlements`（store_manager / admin）

```json
{ "prospect_id": 12, "rule_month": "2026-12" }
```

生成**新版本化快照**（旧 active 版本置 `superseded`，历史保留）。返回：

```json
{
  "id": 901,
  "prospect_id": 12,
  "rule_month": "2026-12",
  "version": 2,
  "store_id": 1,
  "settlement": {
    "counts": { "order_count": 3, "project_order_count": 1, "retail_order_count": 2 },
    "totals": { "gross_amount": 1800.00, "refunded_sum": 0, "excluded_amount": 0 },
    "owner": { "user_id": 11, "user_name": "店长A", "rate": 2.1, "amount": 37.80 },
    "lead":  { "lead_id": 70, "user_id": 22, "user_name": "销售B", "eligible": true, "rate": 0.4, "amount": 7.20 }
  }
}
```

### POST `/project/commission-settlements/run-month`（store_manager / admin）

```json
{ "rule_month": "2026-12", "store_id": 1 }
```

- admin 不传 `store_id` 时遍历全部营业门店；店长强制本店；
- 逐商机生成结算 + 逐门店生成店长到账提成快照；单个商机失败记入 `errors` 不中断整批；
- 返回 `{ month, stores:[...], totals:{ prospects, managers, owner_amount, lead_amount, manager_amount } }`，
  并写一条 `commission_calc_runs(run_type='month_batch')`。

### GET `/project/commission-settlements?rule_month=&store_id=&prospect_id=&user_id=&status=&page=&page_size=`（storeTeam）

分页列表（当前版本与历史版本均可查）。

### GET `/project/commission-settlements/:id`（storeTeam）

返回整行 + 解析后的 `order_snapshot` / `rule_snapshot` / `calc_log`（明细抽屉使用）。

## 4. 店长到账提成

### GET `/project/manager-commissions?rule_month=&store_id=&manager_user_id=&status=&page=&page_size=`（storeTeam）

分页返回 `manager_commission_snapshots`：`receipt_count / receipt_total / refund_total / rate / commission_amount / version / status`。

店长提成由 `run-month` 自动生成；单门店重算可再次执行 `run-month`（版本递增，旧版保留）。

## 5. 计算口径摘要

- 有效金额 = `cancelled` 整单 0、`draft` 不计；其余 `订单总额 − 已完成退款累计`（下限 0）；
- 商机归属人提成 = 有效合计 × `owner_commission_rate`；
- 线索归属人提成 = 有效合计 × `lead_commission_rate`（线索未转化/无归属人时为 0）；
- 店长提成 = 当月 `confirmed` 收款合计 × `manager_receipt_rate`；
- 金额一律两位小数四舍五入（`round2`），比例两位小数。
