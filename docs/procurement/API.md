# 采购管理模块接口文档（RESTful）

基础路径：`/pv/api/erp/procurement`

## 通用约定

- **鉴权**：所有接口均需 `Authorization: Bearer <token>`，且角色必须为 `admin` 或 `procurement_specialist`；其他角色返回 `403`。
- **幂等**：写操作支持请求头 `Idempotency-Key` 或请求体 `idempotency_key`（≤80 字符）。相同键 + 相同请求摘要返回首次结果；不同摘要返回 `409 idempotency_key_conflict`。
- **乐观锁**：更新/删除/提交/审批/撤回/转办均必须传 `version`（当前记录版本号），版本不匹配返回 `409 version_conflict`。
- **错误格式**：`{ "error": "错误码", "details": ... }`。

## 1. 元数据

### GET `/options`

返回采购页面所需数据：主数据供应商列表、产品列表（含单品毛利率）、可转办审批人、状态字典、当前用户。

**响应示例**
```json
{
  "suppliers": [{ "id": 1, "code": "SUP001", "name": "供应商A", "status": "active" }],
  "products": [{ "id": 10, "code": "PRD001", "name": "逆变器", "category": "inverter", "gross_margin": 25 }],
  "approvers": [{ "id": 2, "username": "buyer", "name": "采购专员", "role": "procurement_specialist" }],
  "statuses": ["draft", "pending", "approved", "rejected", "withdrawn", "invalid"],
  "approval_statuses": ["waiting", "pending", "approved", "rejected", "withdrawn", "transferred", "skipped"],
  "current_user": { "id": 2, "name": "采购专员", "role": "procurement_specialist" }
}
```

## 2. 经销商报价

### GET `/quotes`

多维度聚合筛选 + 双分页（偏移分页 / 游标分页）。

**查询参数**

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| keyword | string | 匹配报价单号、标题、供应商编码/名称、产品编码/名称、品牌、型号 |
| supplier_id / product_id | number | 供应商/产品筛选 |
| category / brand / model | string | 品类/品牌/型号筛选 |
| status / currency | string | 状态/币种筛选 |
| created_by | number | 创建人 |
| created_from / created_to | YYYY-MM-DD | 创建时间范围 |
| effective_date | YYYY-MM-DD | 报价在该日期有效的记录 |
| min_price / max_price | number | 报价区间 |
| min_margin / max_margin | number | 毛利率区间 |
| include_invalid | 1 | 是否包含无效报价（默认自动剔除） |
| sort_by / sort_order | string | 排序字段（quote_no/supplier_name/product_name/quoted_price/sale_price/gross_margin_rate/moq/lead_time_days/valid_until/status/created_at），asc/desc |
| pagination_mode | offset/cursor | 分页模式，默认 offset；也可直接传 cursor |
| page / page_size | number | 偏移分页参数，page_size 最大 200 |
| cursor | string | 游标分页 token（上一页返回的 `next_cursor`） |

**响应**
```json
{
  "items": [
    {
      "id": 1, "quote_no": "DQ00001", "supplier_name": "供应商A", "product_name": "逆变器",
      "quoted_price": 100, "sale_price": 133.33, "gross_margin_rate": 25,
      "margin_source": "product_margin", "status": "draft",
      "is_valid": true, "invalid_reasons": [], "version": 1
    }
  ],
  "total": 128,
  "page": 1,
  "page_size": 20,
  "has_more": true,
  "next_cursor": "eyJjcmVhdGVkX2F0Ijoi...",
  "pagination_mode": "offset",
  "include_invalid": false,
  "summary": {
    "total": 128,
    "min_quoted_price": 80, "avg_quoted_price": 112.5, "max_quoted_price": 200,
    "min_sale_price": 106.67, "avg_sale_price": 150,
    "by_status": [{ "name": "draft", "count": 60, "min_price": 80, "avg_price": 110 }],
    "by_supplier": [{ "id": 1, "code": "SUP001", "name": "供应商A", "count": 40, "min_price": 90, "avg_price": 105 }],
    "by_category": [{ "name": "inverter", "count": 70, "min_price": 80, "avg_price": 110 }],
    "generated_for_date": "2026-12-23"
  }
}
```

**无效报价统一过滤规则**（列表/对比/导出/汇总共用）：
- `status` 为 `rejected` / `withdrawn` / `invalid`
- `quoted_price <= 0`
- 供应商不存在或 `status != 'active'`
- 产品不存在或 `status != 'active'`
- `valid_from` 晚于当天（尚未生效）
- `valid_until` 早于当天（已过期）

### POST `/quotes`

创建报价草稿，自动按优先顺序计算建议售价：单品毛利率 `products.gross_margin` → 请求中的 `gross_margin_rate` → 默认 30%。

**请求体**
```json
{
  "supplier_id": 1,
  "product_id": 10,
  "title": "首轮报价",
  "currency": "USD",
  "quoted_price": 100,
  "gross_margin_rate": 20,
  "moq": 10,
  "lead_time_days": 15,
  "warranty_months": 12,
  "payment_terms": "T/T 30%",
  "delivery_place": "金边",
  "valid_from": "2026-12-23",
  "valid_until": "2027-01-22",
  "remark": "含税"
}
```

**响应**：`201`，返回报价详情（含 `sale_price`、`gross_margin_rate`、`margin_source`、`approvals`、`change_logs`）。

### GET `/quotes/:id`

返回报价详情、审批历史（含 `can_act`）与最近 100 条变更快照日志。不存在返回 `404 quote_not_found`。

### PATCH `/quotes/:id`

编辑草稿/已驳回报价。必须传 `version`；仅允许 `draft` / `rejected` 状态。

```json
{ "version": 1, "quoted_price": 120, "gross_margin_rate": 20 }
```

### DELETE `/quotes/:id`

删除草稿/已驳回报价，必须传 `version`（请求体或查询参数）。审批记录随报价级联删除，变更日志保留。

### POST `/quotes/:id/submit`

提交审批，创建新一轮两级审批流程。必须传 `version`。

```json
{ "version": 1, "comment": "请审批", "idempotency_key": "submit-DQ00001" }
```

### POST `/quotes/:id/withdraw`

撤回待审批报价。仅创建人或管理员可操作，必须传 `version`；所有待处理/等待节点标记 `withdrawn`。

```json
{ "version": 2, "comment": "暂缓采购" }
```

### POST `/quotes/:id/approve`

通过当前待审批节点。审批人需匹配节点角色，转办后需为指定处理人（管理员可处理所有节点）。必须传 `version`。

```json
{ "version": 2, "approval_id": 11, "comment": "复核通过" }
```

- 非最后一级：激活下一层 `waiting` 节点为 `pending`，报价保持 `pending`。
- 最后一级：报价状态变为 `approved`，写入 `approved_at`。

### POST `/quotes/:id/reject`

驳回当前节点，报价状态变为 `rejected`，同轮其余节点置为 `skipped`。必须传 `version`。

```json
{ "version": 3, "approval_id": 12, "comment": "价格偏高" }
```

### POST `/quotes/:id/transfer`

转办当前待审批节点给同角色其他活跃用户。必须传 `version` 与 `to_user_id`；原节点标记 `transferred` 并新增一条 `pending` 节点记录。

```json
{ "version": 2, "approval_id": 11, "to_user_id": 5, "comment": "请代处理" }
```

## 3. 报价对比与导出

### POST `/quotes/compare`

对比选中报价或按筛选全量对比；始终自动剔除无效报价。自动计算差异字段集合与每行高亮字段。

**请求体（选中）**
```json
{ "scope": "selected", "quote_ids": [1, 2, 3] }
```
**请求体（全量）**
```json
{ "scope": "all", "filters": { "category": "inverter", "supplier_id": 1 } }
```

**响应**
```json
{
  "scope": "selected",
  "quote_ids": [1, 2, 3],
  "rows": [],
  "excluded": [{ "id": 9, "quote_no": "DQ00009", "invalid_reasons": ["quote_expired"] }],
  "columns": [{ "key": "quote_no", "label": "报价单号" }],
  "diff_fields": ["supplier_name", "quoted_price", "sale_price"],
  "highlights": { "1": ["supplier_name", "quoted_price"], "2": ["supplier_name", "quoted_price"] },
  "summary": {
    "count": 3, "lowest_quoted_price": 80, "lowest_quoted_quote_id": 3,
    "lowest_sale_price": 106.67, "lowest_sale_quote_id": 3,
    "highest_margin_rate": 25, "highest_margin_quote_id": 1,
    "fastest_lead_time_days": 10, "fastest_lead_quote_id": 2
  }
}
```

### POST `/quotes/compare/export`

导出对比 CSV（UTF-8 BOM，含公式注入防护），支持全量/选中。

请求体同 `/quotes/compare`。响应头 `Content-Type: text/csv; charset=utf-8`，`Content-Disposition: attachment; filename="quote-compare-selected-20261223.csv"`。

## 4. 审批任务与日志

### GET `/approvals`

查询审批任务列表。

| 参数 | 说明 |
| --- | --- |
| status | 审批节点状态 |
| quote_id | 报价ID |
| approver_role | 审批角色 |
| assignee_id | 指定处理人 |
| mine | `1` 只看待我处理 |
| keyword | 报价单号/标题/供应商/产品 |
| page / page_size | 分页，默认 1/10，最大 100 |

响应项包含 `can_act`、`quote_version`、`quote_no`、`supplier_name`、`product_name`、`quoted_price`、`step_name`、`approver_role`、`assignee_name`、`status`、`comment` 等。

### GET `/change-logs`

查询数据变更快照日志。

| 参数 | 说明 |
| --- | --- |
| entity_type | `dealer_quote` / `quote_approval` |
| entity_id | 实体ID |
| quote_id | 报价ID |
| action | 操作类型 |
| operator_id | 操作人 |
| page / page_size | 分页，默认 1/20，最大 100 |

## 5. 错误码

| HTTP | 错误码 | 说明 |
| --- | --- | --- |
| 400 | `supplier_id_required` / `supplier_not_found` / `supplier_inactive` | 供应商校验 |
| 400 | `product_id_required` / `product_not_found` / `product_inactive` | 产品校验 |
| 400 | `quoted_price_required` / `invalid_quoted_price` | 报价金额校验 |
| 400 | `invalid_validity_period` / `invalid_valid_from` / `invalid_valid_until` | 有效期校验 |
| 400 | `invalid_gross_margin_rate` / `invalid_moq` / `invalid_lead_time_days` / `invalid_warranty_months` | 字段校验 |
| 400 | `parameter_not_found` 等 | 见通用错误处理 |
| 400 | `invalid_quote_id` / `invalid_cursor` / `quote_ids_required` | 参数校验 |
| 400 | `to_user_id_required` / `invalid_transfer_target` / `transfer_role_mismatch` / `transfer_to_self` | 转办校验 |
| 403 | `approval_forbidden` / `withdraw_forbidden` | 审批/撤回权限不足 |
| 404 | `quote_not_found` | 报价不存在 |
| 409 | `version_conflict` | 乐观锁冲突 |
| 409 | `quote_not_editable` / `quote_not_deletable` / `quote_not_submittable` / `quote_not_pending` / `quote_not_withdrawable` | 状态不允许 |
| 409 | `no_pending_approval` / `idempotency_key_conflict` / `idempotency_in_progress` | 流程/幂等冲突 |
| 403 | 权限中间件拒绝 | 非 admin / procurement_specialist 角色 |
