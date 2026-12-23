# 采购管理模块数据库表结构设计

迁移脚本：`apps/backend/database/migrations/110_procurement_module.sql`

## 设计原则

1. **复用主数据供应商**：采购模块不新建独立供应商表，所有供应商字段、状态、生命周期均来自现有 `suppliers` 表。
2. **外键强关联**：`dealer_quotes.supplier_id` 与 `quote_approvals.supplier_id` 均建立指向 `suppliers.id` 的外键（`ON DELETE RESTRICT ON UPDATE CASCADE`），保证数据一致性。
3. **供应商生命周期联动**：主数据停用供应商（`suppliers.status != 'active'`）后，底层统一无效报价过滤逻辑会自动将其报价判定为 `supplier_inactive` 并从列表/对比/导出中剔除。
4. **乐观锁 + 幂等**：`dealer_quotes.version`、`quote_approvals.version` 作为乐观锁版本号；`procurement_idempotency` 在事务内登记幂等键与响应快照。
5. **快照留痕**：`procurement_change_logs` 记录变更前后 JSON 快照、字段级 diff、操作人、幂等键及通知渠道。

## 1. 经销商报价表 `dealer_quotes`

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| id | BIGINT UNSIGNED | PK, AUTO_INCREMENT | 主键 |
| quote_no | VARCHAR(40) | NOT NULL, UNIQUE | 报价单号（DQ + 5 位流水） |
| title | VARCHAR(160) | NULL | 报价标题 |
| supplier_id | BIGINT UNSIGNED | NOT NULL, FK → suppliers.id | 主数据供应商ID |
| product_id | BIGINT UNSIGNED | NOT NULL, FK → products.id | 产品主数据ID |
| currency | VARCHAR(10) | NOT NULL DEFAULT 'USD' | 币种 |
| quoted_price | DECIMAL(14,2) | NOT NULL DEFAULT 0 | 经销商报价 |
| sale_price | DECIMAL(14,2) | NOT NULL DEFAULT 0 | 自动计算的建议售价 |
| gross_margin_rate | DECIMAL(6,2) | NOT NULL DEFAULT 30 | 计算售价使用的毛利率(%) |
| margin_source | VARCHAR(20) | NOT NULL DEFAULT 'default_margin' | `product_margin` / `quote_margin` / `default_margin` |
| moq | INT UNSIGNED | NOT NULL DEFAULT 1 | 最小起订量 |
| lead_time_days | INT UNSIGNED | NOT NULL DEFAULT 0 | 交期(天) |
| warranty_months | INT UNSIGNED | NOT NULL DEFAULT 0 | 质保(月) |
| payment_terms | VARCHAR(160) | NULL | 付款条件 |
| delivery_place | VARCHAR(160) | NULL | 交货地点 |
| valid_from | DATE | NULL | 生效日期 |
| valid_until | DATE | NULL | 失效日期 |
| remark | VARCHAR(500) | NULL | 备注 |
| status | VARCHAR(20) | NOT NULL DEFAULT 'draft' | `draft/pending/approved/rejected/withdrawn/invalid` |
| version | INT UNSIGNED | NOT NULL DEFAULT 1 | 乐观锁版本号 |
| idempotency_key | VARCHAR(80) | NULL, UNIQUE | 创建请求幂等键 |
| created_by | BIGINT UNSIGNED | NULL | 创建人ID |
| created_by_name | VARCHAR(80) | NULL | 创建人姓名 |
| submitted_at | DATETIME | NULL | 提交时间 |
| approved_at | DATETIME | NULL | 终审通过时间 |
| rejected_at | DATETIME | NULL | 驳回时间 |
| withdrawn_at | DATETIME | NULL | 撤回时间 |
| created_at / updated_at | TIMESTAMP | 默认 CURRENT_TIMESTAMP | 创建/更新时间 |

索引：`uk_dealer_quotes_no(quote_no)`、`uk_dealer_quotes_idempotency(idempotency_key)`、`idx_dealer_quotes_supplier`、`idx_dealer_quotes_product`、`idx_dealer_quotes_status`、`idx_dealer_quotes_currency`、`idx_dealer_quotes_valid_until`、`idx_dealer_quotes_created(created_at,id)`（供双分页/游标使用）。

## 2. 报价审批表 `quote_approvals`

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| id | BIGINT UNSIGNED | PK, AUTO_INCREMENT | 主键 |
| quote_id | BIGINT UNSIGNED | NOT NULL, FK → dealer_quotes.id (ON DELETE CASCADE) | 报价ID |
| supplier_id | BIGINT UNSIGNED | NOT NULL, FK → suppliers.id | 主数据供应商ID（冗余并强制一致性） |
| round | INT UNSIGNED | NOT NULL DEFAULT 1 | 提交轮次（驳回后重提递增） |
| step_no | INT UNSIGNED | NOT NULL DEFAULT 1 | 审批层级 |
| step_name | VARCHAR(80) | NOT NULL | 节点名称 |
| approver_role | VARCHAR(40) | NOT NULL | 审批角色（`procurement_specialist` / `admin`） |
| assignee_id | BIGINT UNSIGNED | NULL | 转办指定处理人ID |
| assignee_name | VARCHAR(80) | NULL | 转办指定处理人姓名 |
| status | VARCHAR(20) | NOT NULL DEFAULT 'pending' | `waiting/pending/approved/rejected/withdrawn/transferred/skipped` |
| comment | VARCHAR(500) | NULL | 审批意见 |
| acted_by | BIGINT UNSIGNED | NULL | 实际处理人ID |
| acted_by_name | VARCHAR(80) | NULL | 实际处理人姓名 |
| acted_at | DATETIME | NULL | 处理时间 |
| version | INT UNSIGNED | NOT NULL DEFAULT 1 | 乐观锁版本号 |
| idempotency_key | VARCHAR(80) | NULL, UNIQUE | 审批动作幂等键 |
| created_by / created_by_name | BIGINT / VARCHAR(80) | NULL | 创建人 |
| created_at / updated_at | TIMESTAMP | 默认 CURRENT_TIMESTAMP | 时间 |

索引：`uk_quote_approvals_idempotency`、`idx_quote_approvals_quote(quote_id, round, step_no)`、`idx_quote_approvals_supplier`、`idx_quote_approvals_status`、`idx_quote_approvals_assignee`、`idx_quote_approvals_role`。

默认两级审批流：
1. `step_no=1` 采购专员复核（`procurement_specialist`，初始 `pending`）
2. `step_no=2` 管理员终审（`admin`，初始 `waiting`）

## 3. 变更快照日志表 `procurement_change_logs`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | BIGINT UNSIGNED PK | 主键 |
| entity_type | VARCHAR(40) | `dealer_quote` / `quote_approval` |
| entity_id | BIGINT UNSIGNED NULL | 实体ID |
| quote_id | BIGINT UNSIGNED NULL | 报价ID |
| supplier_id | BIGINT UNSIGNED NULL | 供应商ID |
| action | VARCHAR(40) | create/update/delete/submit/approve/reject/withdraw/transfer |
| before_snapshot | JSON NULL | 变更前快照 |
| after_snapshot | JSON NULL | 变更后快照 |
| diff_snapshot | JSON NULL | 字段级差异 `{ changed_fields, changes }` |
| operator_id / operator_name / operator_role | BIGINT / VARCHAR / VARCHAR | 操作人信息 |
| request_id | VARCHAR(80) NULL | 请求追踪ID |
| idempotency_key | VARCHAR(80) NULL | 幂等键 |
| notify_channels | JSON NULL | 通知渠道列表（internal/email/wecom/feishu） |
| created_at | TIMESTAMP | 创建时间 |

索引：`idx_procurement_logs_quote`、`idx_procurement_logs_entity(entity_type, entity_id)`、`idx_procurement_logs_action`、`idx_procurement_logs_created(created_at,id)`。

## 4. 事务幂等登记表 `procurement_idempotency`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| idempotency_key | VARCHAR(80) PK | 幂等键 |
| action | VARCHAR(80) | 动作标识（如 `quote.submit:12`） |
| request_hash | CHAR(64) | 请求摘要 SHA-256（含动作、操作人、请求体） |
| response_json | LONGTEXT NULL | 首次成功响应快照，用于重放 |
| created_at | TIMESTAMP | 创建时间 |

## 5. 复用表说明

| 现有表 | 用途 |
| --- | --- |
| suppliers | 唯一供应商主数据来源，报价/审批外键引用 |
| products | 产品主数据，读取单品 `gross_margin` 用于自动售价计算 |
| users | 审批人/转办目标、角色校验、通知接收人 |
| notifications | 采购通知（type=`procurement`, biz_type=`dealer_quote`），支持内部消息/邮件/外部 Webhook |
| audit_logs | 采购写操作同步记录系统审计日志 |
| sys_sequences | 报价单号 `DQ` 流水生成 |
