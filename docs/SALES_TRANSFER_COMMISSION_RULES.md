# 线索/商机移交、提成核算与订单关联规则说明

> 版本：2026-12 规则批次（迁移 `119_transfer_project_requests_commission_trigger.sql`）
> 适用系统：solar-setup 光伏工程 ERP（模块化单体：`apps/backend` Node.js + MySQL，`apps/frontend` Vue3 + Element Plus）
> 本文面向业务方、店长、系统管理员与后续维护研发，是本批次全部规则的唯一口径说明。

---

## 1. 角色与权限边界总表

| 操作 / 能力 | 系统管理员 admin | 店长 store_manager | 店员/销售 store_clerk | 其他角色（财务/仓库/工程师/队长等） |
|---|---|---|---|---|
| 线索/商机**普通移交**（移交给其他同店销售） | ✅ 跨店可操作 | ✅ 仅本店 | ❌ 默认无，可由权限页单独授权 | ❌ 默认无，可单独授权 |
| 店长把**销售名下**线索/商机**移交至本人** | ✅ 直接审批/执行 | ⚠️ 发起后进入 `pending_admin`，**自己不能审批** | ❌ | ❌ |
| 审批「店长自移交」申请 | ✅ 唯一审批人 | ❌（审批中心按钮不可用，接口 403） | ❌ | ❌ |
| 审批「无商机项目工单」申请 | ✅ | ✅ 仅本店 | ❌ | ❌ |
| 创建**绑定商机**的项目工单 | ✅ 任意商机 | ✅ 本店任意商机 | ✅ 仅本人为 owner 的商机 | ❌（路由层仅门店销售角色） |
| 创建**不绑定商机**的项目工单 | ✅（需指定门店） | ✅ 提交后店长审批 | ✅ 提交后**店长审批**（防抢单） | ❌ |
| 零售开单绑定商机 | ❌ 系统一律禁止（含 admin） | ❌ | ❌ | ❌ |
| 订单确认（成交） | ✅ | ✅ | ❌（现状保持） | ❌ |
| 财务收款录入 / 确认 | 录入：finance、admin；确认：store_manager、admin（现状保持） | | | |

**授权扩展机制**：所有新接口在应用启动时由权限目录自动同步到 `permissions` 表（权限码形如 `api:POST /pv/api/erp/project/leads/:id/transfer`）。系统管理员可在「权限管理」页对任意角色勾选放开或显式关闭，`role_permissions` 覆盖优先于代码默认角色。后端服务层另有门店范围与 owner 硬校验，前端隐藏按钮不构成安全边界。登录/`/auth/me` 会下发 `api_permissions`（该角色被单独授予的 `api:*` 码），前端通过 `auth.canApi(code)` 控制移交按钮；旧会话在路由守卫检测到缺少该字段时自动刷新一次。

**防绕过收敛**：商机通用更新接口 `PATCH /project/prospects/:id` 中的 `owner_user_id` 变更同样统一委托移交服务处理——店长经编辑弹窗把销售名下商机改成自己时，后端一样落 `pending_admin` 审批单（前端保存后提示"需管理员审批"），不存在经通用编辑通道绕过自移交审批的路径；店员经 PATCH 改 owner 仍被 `prospect_owner_change_forbidden` 拒绝，被单独授权的店员应使用专用 `POST .../transfer`。

---

## 2. 线索 / 商机移交规则

### 2.1 支持的移交对象与完整流程

系统支持两类业务对象的**单对象移交**：

- 线索 Lead：`POST /pv/api/erp/project/leads/:id/transfer`
- 商机 Prospect：`POST /pv/api/erp/project/prospects/:id/transfer`

请求体：

```json
{ "to_user_id": 21, "reason": "客户交接给赵销售跟进" }
```

流程包含「发起 → 状态判定 →（审批）→ 归属关系更新 → 审计/通知」完整闭环：

1. 校验对象存在、目标人为**同门店在职**的 `store_manager/store_clerk`；
2. 校验操作人角色与门店范围；目标人与现 owner 相同返回 `409 transfer_same_owner`；
3. 同一对象已存在 `pending_admin` 移交单时返回 `409 transfer_request_pending`，防止重复发起；
4. **普通移交**：同一数据库事务内更新 `leads/prospects.owner_user_id/owner_user_name`；线索另写 `lead_transfers` 流水；写 `audit_logs`（action=`transfer`，含前后归属与原因）；通知新归属人；
5. **店长自移交特殊场景**（见 2.2）：不更新归属，生成审批单并通知管理员。

> 既有的「销售离职/调岗批量移交」`POST /project/user-handover` 保持不变，与本单对象移交互补。

### 2.2 店长「销售名下 → 本人」自移交审批（强制）

判定函数：`sales-rules.isManagerSelfTakeover()`，同时满足以下条件即命中：

1. 操作人角色为 `store_manager`；
2. 目标归属人 `to_user_id` = 操作店长本人；
3. 对象当前存在**另一位**归属人（从销售名下接管；无 owner 的公共池分配不触发）。

命中后：

| 阶段 | 数据状态 | 归属关系 |
|---|---|---|
| 店长发起 | 写 `ownership_transfer_requests`，`status=pending_admin`；审计 action=`request`；HTTP `202 {approval_required:true, request_id}` | **不变更**，仍为原销售 |
| 管理员审批通过 | 申请单 `approved`；同事务更新 owner、写 `lead_transfers`（线索）与审计 action=`approve`/`transfer` | **此时才生效**为店长 |
| 管理员驳回 | 申请单 `rejected`，记录 `review_remark`；审计 action=`reject` | **完整保留原归属**，不做任何写操作 |
| 审批期间归属被他人变更 | 审批通过时乐观校验 `from_user_id`，不一致返回 `409 transfer_state_changed`，避免覆盖 | 保持当前归属 |

审批结果（通过/驳回）由审批中心统一向**发起人**推送站内通知（`approvals/routes.js` 通用通知，bizType=`ownership_transfer`）。管理员发起的普通移交直接生效，无需自审批。

### 2.3 审批中心接入

- 新业务类型 `ownership_transfer` 已加入审批中心 UNION 收件箱、筛选字典、详情元数据与决策分发；
- 审批流配置种子：`OWNERSHIP_TRANSFER`（审批角色 `admin`，默认启用），管理员可在「审批流配置」页停用/调整名称（审批角色限定为 admin/store_manager，本流程代码层强制 admin 终审）。

---

## 3. 提成核算规则

### 3.1 唯一触发节点：成交 + 全额付款

系统口径：销售订单状态 `draft → confirmed` 中的 **`confirmed` 即「成交」**（沿用代码与历史注释口径，不新增订单状态）。

提成核算 `commissionService.settleOrderAfterPayment(conn, orderId, ctx)` 只在以下两个**同一事务**内的时点被调用，其他任何操作（建单、报价、部分收款、手工接口）都不会提前或延后计提：

| 触发点 | 位置 | 典型场景 | 闸口行为 |
|---|---|---|---|
| `order_confirm` | `sales/service.js confirmOrder`（店长确认订单事务内） | **零售单开单即全额收款**，确认时累计已确认回款=订单额，立即核算 | 不满足全款则返回 `deferred`，不落提成记录 |
| `receipt_paid` | `finance/service.js confirmReceipt`（收款确认事务内） | 项目单分期收款，**最后一笔收款被店长/管理员确认、累计回款达到订单全额**时立即核算 | 此前各笔收款均不计提 |

**全款判定**（`sales-rules.isOrderFullyPaid`）：订单 `status='confirmed'` 且该订单关联的 `receipts.status='confirmed'` 累计金额 ≥ `sales_orders.total_amount`（0.01 容差）。收款通过 `receipts.sales_order_id` 或 `receipts.project_id → projects.sales_order_id` 归因，OR 匹配不会重复计行。

**幂等与冲正**：`commission_records.uk_commission_order` 保证一订单最多一条记录；重复触发返回 `already_allocated`。订单作废 `cancelOrder` 调 `reverseForOrder` 将记录置 `reversed`；退款 `refundForOrder` 按既有规则比例扣减/全额冲正。

### 3.2 核算每一步判定标准

```
订单成交(confirmed) + 累计已确认回款≥应收
  └─ 步骤1 识别订单来源：存在 projects.sales_order_id 关联 = project；否则 = retail（零售）
  └─ 步骤2 加载商机/线索/相关用户，执行 sales-rules.resolveCommissionParties 资格判定
  └─ 步骤3 唯一基数：paidAmount = 该订单累计已确认实际回款（不是订单总额、不是报价、不是目标额）
  └─ 步骤4 按当月 commission_rules（commission_rate / provider_share_pct 或 fixed 模式）计算
  └─ 步骤5 写 commission_records（含 trigger_stage / paid_basis / qualification_json 审计快照 / settled_at）
```

### 3.3 资格判定场景矩阵

| # | 业务场景 | 线索侧提成（provider 列） | 跟进/个人侧提成（owner 列） | 依据与说明 |
|---|---|---|---|---|
| 1 | **零售订单**（无项目工单） | 0，且**不生成任何个人提成记录** | 0 | 零售业绩仅计入所属门店团队业绩、目标达成与团队/店长到账提成；完全不参与个人提成核算 |
| 2 | **项目工单未绑定商机** | 无（不存在线索转商机提成） | **工单创建人 `projects.created_by` 取得全部个人提成**（按当月规则计算的个人提成总额，owner 份额 100%） | 申请审批通过建单时 `created_by` 固定为申请人 |
| 3 | 项目订单 + 绑定商机（常规） | **唯一主体 = 线索转商机操作人** `prospects.converter_user_id`（2026-12 起两条转化入口均落记录） | 商机当前 owner `prospects.owner_user_id` | 两方按 `provider_share_pct`（默认 16%/0.4%）与其余份额（默认 84%/2.1%）拆分；固定奖励模式按原逻辑 |
| 4 | 历史商机无 `converter_user_id` | 保守回退 `leads.provider_user_id`，并在 `qualification_json.flags.legacy_provider_fallback=true` 打标 | 商机 owner | **新单新生效，历史已结算月份/快照不追溯、不重算** |
| 5 | 转化操作人 = 商机 owner（同一人） | 不重复计发线索部分（lead 置空） | 按 owner 份额取得 | 满足「唯一具备资格、其他角色不得重复获取该部分」 |
| 6 | **店长全程独立**完成「线索转商机」+「商机转订单」 | 豁免为 0 | 豁免为 0（写零金额审计记录，原因 `manager_self_full_flow_team_receipt_only`） | 判定：同一位店长同时是 `converter_user_id`（转化操作人）与订单创建人/项目销售操作人，且商机没有归属给销售店员（`owner_user_id` 为空，或 owner 就是该店长）；若商机仍归属某店员则不豁免（见场景 7）。店长仅保留**团队当月已确认到账提成**（v2 店长到账快照，见 3.5） |
| 7 | 店长转化但店员下单（非全程独立） | 按场景 3 正常判定 | 正常 | 三个同一条件必须同时成立才豁免 |

资格判定的完整输入、输出、闸口与规则快照都会序列化到 `commission_records.qualification_json`，配合 `trigger_stage`（`order_confirm`/`receipt_paid`）、`paid_basis`、`settled_at` 满足审计与客诉核查。

### 3.4 关于「当月核算基数 = 当月实际回款」

- 实时提成记录在**全款到账触发时点**落账，`amount_basis/paid_basis` 取该订单触发时的实际回款金额；
- 项目分期跨月时，个人提成在全款结清月触发；门店团队/店长提成继续按「自然月内 `receipts.status='confirmed'` 实际到账合计」由月度结算统计（见 3.5），与本规则不冲突；
- 任何列表、看板、目标页均不得用报价金额、合同金额或应收金额替代回款作为提成基数。

### 3.5 与既有两套提成模块的关系（保留、不破坏）

- `commission-service.js`（v1 实时 `commission_records`，提成与成交当量页面使用）：**本批次改造其触发与资格口径**，新增 `settleOrderAfterPayment`；旧 `allocateForOrder` 保留导出但订单确认链路不再调用。
- `prospect-commission-service.js` + `commission-calc.js`（v2 商机维度版本化结算快照、店长月度到账提成、月度批处理）：**保留**，作为月度复核、店长团队到账提成与不可变快照台账；其手工「商机-订单关联」接口已封堵 `retail` 类型，零售单不得再建立商机关联；历史 `retail` 映射保留只读用于旧快照追溯。
- 提成规则比例仍仅 admin 可在「提成规则」页按月维护，历史月份只读。

---

## 4. 订单 ↔ 商机 / 项目工单关联约束

### 4.1 一个商机仅可关联一个项目订单（强校验）

- **项目订单**由已审批报价转单生成（`sales/createOrderFromQuote`），继承 `projects.prospect_id`；创建时对商机加 `FOR UPDATE` 行锁并查询未作废订单，已存在则抛出 **`409 prospect_already_ordered`**，事务回滚，杜绝并发重复绑定；
- 项目工单创建（`project/createOpportunity`）增加前置拦截：该商机已存在 `sales_order_id IS NOT NULL` 的有效项目工单时同样返回 `prospect_already_ordered`；
- 数据层已有 `prospect_order_links.uk_pol_one_project` 生成列唯一键，保证每个商机最多一条 `order_kind='project'` 的权威映射；
- 作废订单（`status='cancelled'`）释放占用，允许重新开单；作废/删除/退款的冲正链路保持原状。

### 4.2 零售订单与商机完全解耦

- `sales/createOrder` 收到非空 `prospect_id` 一律 **`400 retail_order_prospect_forbidden`**（不再有「选填绑定」分支）；
- 前端零售开单弹窗已移除「绑定商机」控件与相关客户档案联动，客户档案选择器始终可用；
- 历史零售订单的 `prospect_id` 与列表/详情「商机号」只读展示保留，不做数据清洗；
- 零售订单业绩统一计入所属门店团队业绩（`sales_orders` 按 `store_id` 汇总：目标达成、团队榜、团队提成池），**不产生个人提成记录**（见 3.3 场景 1）。

### 4.3 绑定商机的权限（创建项目工单时）

`sales-rules.canBindProspectOnProjectCreate`：

| 角色 | 绑定权限 |
|---|---|
| admin | 任意商机 |
| store_manager | 本门店任意商机（跨店 `403 store_forbidden`） |
| store_clerk | 仅 `prospects.owner_user_id = 本人`，否则 `403 prospect_bind_forbidden` |
| 其他角色 | `403 prospect_bind_forbidden`（路由默认仅门店销售角色可达） |

前端商机下拉按同一口径过滤；无绑定权限的店员可改用「无商机项目工单申请」，走店长审批，形成防抢单闭环。

---

## 5. 未绑定商机的项目工单与防抢单审批

### 5.1 为什么不直接建单

原系统 `POST /project/opportunities` 强制要求 `prospect_id`。本批次新增独立申请通道，使「无线索/无商机来源」的真实工程项目可被受理，同时通过店长审批防止销售以新建工单方式恶意抢占客户/项目。

### 5.2 状态机与流程

```
店员/店长/admin 提交 POST /project/project-create-requests
        │  写 project_create_requests(status=pending) + payload_json 快照 + audit(request)
        ▼
审批中心「无商机项目工单审批」（biz_type=project_create）
        ├── 店长（本店）/ admin 驳回 → rejected + review_remark；不产生 projects；通知申请人
        └── 店长（本店）/ admin 通过 → 同事务：
                 ① 生成 PJ 单号，INSERT projects(status=created, prospect_id=NULL,
                    created_by=申请人, customer_* 取申请快照)
                 ② 申请单 approved + created_project_id 回写
                 ③ audit：project_create_request.approve + project.create_from_request
                 ④ 审批中心通用通知申请人
```

- 申请字段：`customer_name`（必填）、`customer_phone`、`customer_address`、`capacity_kw`、`system_type`、`has_grid_connection`（0/1/空）、`requirements`、`remark`；admin 可传 `store_id`，门店角色固定本人门店；
- 申请单支持在审批中心按业务类型 `project_create` 筛选；店员视角仅见本人提交的单据（审批中心数据范围沿用 `requested_by` 过滤）；
- 审批通过后工单进入既有项目状态机（勘测 → 报价 → 签约 → 交付 → 结清），后续报价转项目订单时按第 3 章规则核算提成（未绑商机 → 工单创建人全额个人提成）。

---

## 6. 审计日志与通知

- **审计**：所有移交（申请/通过/驳回/直接变更）、工单申请（提交/通过/驳回/建单）、提成落账均写 `audit_logs`，记录操作人、前后值、原因与关联单号；提成资格判定另存 `commission_records.qualification_json` 结构化快照；
- **站内通知**：
  - 普通移交 → 新归属人；
  - 店长自移交申请 → 全体 admin；审批结果 → 发起人（通过/驳回文案由审批中心统一生成）；
  - 无商机工单申请 → 本店店长；审批结果 → 申请人；
- 通知失败不阻断主事务之外的既有重试/告警策略（沿用 `notificationService.dispatch`）。

---

## 7. 接口清单（本批次新增/变更）

| 方法 & 路径 | 角色 | 说明 |
|---|---|---|
| `POST /pv/api/erp/project/leads/:id/transfer` | admin、store_manager（可授权） | 线索移交/自移交申请 |
| `POST /pv/api/erp/project/prospects/:id/transfer` | admin、store_manager（可授权） | 商机移交/自移交申请 |
| `POST /pv/api/erp/project/project-create-requests` | admin、store_manager、store_clerk | 无商机项目工单申请（202 待审批） |
| `GET /pv/api/erp/approvals?biz_type=ownership_transfer` | 按审批中心数据范围 | 移交审批收件箱 |
| `GET /pv/api/erp/approvals?biz_type=project_create` | 按审批中心数据范围 | 工单申请审批收件箱 |
| `POST /pv/api/erp/approvals/ownership_transfer/:id/approve|reject` | **仅 admin** | 店长自移交终审 |
| `POST /pv/api/erp/approvals/project_create/:id/approve|reject` | admin / 本店店长 | 无商机工单审批 |
| `POST /pv/api/erp/sales/orders/:id/confirm` | store_manager、admin | 成交确认 + 全款提成触发（返回体新增 `commission` 触发结果） |
| `POST /pv/api/erp/finance/receipts/:id/confirm` | store_manager、admin | 收款确认 + 尾款全款提成兜底触发（返回体新增 `commission`） |

---

## 8. 错误码表（新增/强化）

| HTTP | error code | 触发条件与处理 |
|---|---|---|
| 400 | `retail_order_prospect_forbidden` | 零售订单提交了 `prospect_id`；前端应移除入口，调用方不得绕过 |
| 403 | `transfer_forbidden` | 非授权角色发起移交（默认仅 admin/店长，或未被权限页授权） |
| 403 | `store_forbidden` | 店长操作/目标人不属于本门店 |
| 403 | `prospect_bind_forbidden` | 非 owner 店员（或其他角色）尝试在工单中绑定他人商机 |
| 403 | `approval_forbidden` | 店长试图审批 `ownership_transfer`（该类仅 admin） |
| 404 | `lead_not_found` / `prospect_not_found` / `approval_not_found` | 对象或审批单不存在 |
| 409 | `transfer_same_owner` | 目标人就是当前归属人 |
| 409 | `transfer_request_pending` | 同一对象已有待审批移交单 |
| 409 | `transfer_state_changed` | 审批期间对象归属已变化，需管理员重新核实 |
| 409 | `prospect_already_ordered` | 商机已绑定有效项目订单/项目工单，强校验拦截 |
| 409 | `approval_processed` | 审批单已处理，禁止重复决策 |
| 400 | `transfer_target_required` / `transfer_target_not_found` / `transfer_target_inactive` / `invalid_transfer_target` | 目标人参数非法或非在职同店销售 |
| 400 | `invalid_transfer_object_type` / `transfer_object_id_required` | 移交路径参数非法 |

前端对 409/403 应直接展示后端 `error` 码对应的中文提示；错误响应体保持 `{ error, details? }` 统一结构。

---

## 9. 测试与验收用例矩阵

自动化纯规则与路由测试：`apps/backend/test/sales-rules/sales-rules.test.js`（25 用例，`npm run test:rules`），覆盖：

1. **移交审批分支**：店长自移交命中/移交他人/店员与 admin 不触发/无 owner/已属本人/未知角色保守策略；目标人合法性矩阵；
2. **绑定权限**：admin、本店店长、跨店店长、owner 店员、非 owner 店员、工程师；
3. **关联约束**：零售携带商机即违规；一商机一有效订单（作废单与自身排除）；
4. **全款闸口**：未确认、部分回款、足额、0.01 容差；
5. **提成资格 10 场景**：零售排除、无商机工单创建人全额、常规转化人优先、历史 provider 回退、同人不重复、店长全程独立豁免、非全程不豁免、基数取实际回款、无 owner 线索店长全程豁免、店长代转化但商机归属店员不豁免；
6. **路由注册**：三条新接口已挂载。

回归：`npm run test:commission`（commission-calc / rule-policy，36 用例）与 `npm test` 全量前端无关的后端测试入口。建议补充的人工/集成验收（需本地 MySQL 与前后端联调）：

- 店长对店员线索/商机点「移交至本人」→ 审批中心出现待办且店长无审批按钮；admin 通过后 owner 变更、通知到达、审计可查；驳回后 owner 不变；
- 店员为他人商机创建工单被 403；改用无商机申请 → 店长审批通过 → 项目列表出现 `created` 工单且创建人为该店员；
- 零售开单弹窗无商机控件；直接构造请求带 `prospect_id` 返回 400；
- 项目订单未全款时确认不产生提成；尾款收款确认后生成且仅生成一条 `commission_records`，金额基数=累计回款；店长全程独立场景金额为 0 且 `qualification_json.flags.manager_self_full_flow=true`。

---

## 10. 部署与兼容说明

1. 执行迁移：在 `apps/backend` 配置好 `DB_NAME/DB_USER` 后于仓库根运行 `npm run migrate`（迁移文件只新增表/列/种子，不修改既有列、不清洗历史数据）；
2. 重启后端后权限目录自动同步新接口；如角色曾被权限页显式覆盖，按需要在「权限管理」页对目标角色勾选移交权限；
3. 前端构建：`npm run build`；发布静态资源后 PC 与手机端均需回归移交弹窗、工单申请弹窗、零售开单弹窗与审批中心；
4. 历史零售-商机映射、历史 `provider_user_id` 提成口径保持只读兼容；新规则仅对迁移后新发生的移交、审批、订单触发与提成落账生效；
5. 本批次不改动底层公共库（`packages/service-kit`）、不新增全局变量、接口保留入参校验、IO 保留异常捕获与事务边界，沿用统一错误码与审计组件。
