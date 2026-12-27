# 光伏 ERP 业务手册（权威口径版）

> 版本：2026-12-27 修订（对应 dev 分支未提交改动 + 迁移 `125_sales_order_performance_owner.sql`）
> 适用：柬埔寨光伏门店业务（线索 → 商机 → 报价 → 订单 → 收款 → 交付 → 售后 → 提成/目标）
>
> **口径原则**：本手册以当前代码与数据库迁移为准。旧文档（如 [ROLE_BUSINESS_FLOWS.md](./ROLE_BUSINESS_FLOWS.md)、[SALES_CLERK_OPERATIONS.md](./SALES_CLERK_OPERATIONS.md)、[commission/OPERATIONS.md](./commission/OPERATIONS.md)）中与本手册冲突的描述，以本手册为准；被修订的位置已在旧文档顶部加了指引。
> 更深的问题清单与改造路线见 [REVIEW_SALES_FLOW_COMMISSION_TARGETS_20261226.md](./REVIEW_SALES_FLOW_COMMISSION_TARGETS_20261226.md)。

---

## 0. 一页看懂主链路（先记这 10 步）

```text
① 录线索 lead
   └─ 自动按手机号匹配客户档案；同客户已有在途商机时进入「重复机会仲裁」
② 跟进 + 五维问卷
③ 线索「转为商机」（唯一正门：资格问卷 /leads/:id/qualify）
   └─ 旧的「直接转客户并虚构成交」接口 /leads/:id/convert 已停用（返回 410）
④ 商机推进：in_progress → quoted（报价）→ negotiating（谈判）
⑤ 报价提交 → 店长审批通过（驳回需填原因）
⑥ 报价转销售订单（或门店零售直接开单）
   └─ 一个商机最多一张有效（非取消）销售订单；零售单不允许挂商机
⑦ 店长「确认订单」
   └─ 系统在同一事务内自动把商机置为 won（自动赢单），并回写线索转化时间
⑧ 合同收款计划：定金 / 进度款 / 尾款
   └─ 财务录入收款 → 店长确认核销；全款到账触发订单提成计提（幂等，每单一条）
⑨ 项目交付：勘测 → 领料出库 → 施工 → 验收/并网 → 结清 → 自动质保
⑩ 月度：佣金账单（只含 V1 订单提成 + 店长到账提成）+ 门店/个人目标达成 + PIP 评估
```

三条不能破的红线：

1. **成交事实只认订单与收款**：商机可以手动标记成交，但系统会校验是否有订单、金额是否一致并告警；正常路径是订单确认自动赢单。
2. **同一业绩只计一次**：重复机会要仲裁；一个商机只能有一张有效订单；V2 商机聚合结算是**试算台账，不发钱**，不能和订单提成相加。
3. **发钱与生产数据操作需人工决策**：提成规则、月度账单、退款审批、迁移上线、生产部署都必须由管理员/店长在系统内确认，代码不会自动发钱。

---

## 1. 角色与菜单总表

系统当前有 **10 个正式角色**（代码：`apps/backend/src/auth/service.js` 角色白名单；页面权限目录：`apps/backend/src/common/permissions.js`）。`applicant` 仅为自助注册待分配占位，不是业务角色。

| 角色标识 | 中文名 | 数据范围 | 主要菜单（前端路由 `apps/frontend/src/router/index.js`） |
| --- | --- | --- | --- |
| `admin` | 系统管理员 | 全部门店 | 全部菜单 + 主数据、账号管理、权限管理、产品参数、供货价审批、供应商主数据 |
| `store_manager` | 店长 | 本门店（管理员可跨店） | 概览、门店销售、销售活动看板、促销、订单模拟器、提成与成交、客户档案、商机等级、线索、商机、项目工单、售后、库存领料、财务应收、门店目标、审批管理、PDM 产品、销售定价、消息 |
| `store_clerk` | 门店店员 | 本人客户/线索/商机 + 本店公共数据只读 | 同上但无销售定价、无财务应收，审批中心只读 |
| `finance` | 公司财务 | 跨门店财务数据 | 概览、项目工单（只读）、售后（只读）、财务应收、消息 |
| `warehouse` | 仓库管理员 | 跨门店库存 | 概览、库存领料、项目工单（只读）、消息 |
| `electrical_engineer` | 电气工程师 | 仅指派给本人的项目/售后 | 概览、销售活动看板、项目工单、售后服务、库存领料（只读领料单）、消息 |
| `structural_engineer` | 结构工程师 | 仅指派给本人的项目/售后 | 同电气工程师 |
| `construction_captain` | 施工队长 | 仅指派给本人的项目 | 概览、销售活动看板、项目工单、售后服务、库存领料（只读领料单）、消息 |
| `procurement_specialist` | 采购专员 | 采购域 | 经销商报价、报价对比、报价审批、成本价管理、采购业务属性、消息 |
| `supplier` | 供应商 | 本供应商数据 | 供应商产品、消息 |

> 菜单可见性 = 前端路由 `roles/perm` + 后端接口 `roles()` 双重校验。即使绕过页面直接调接口，后端仍按角色与门店范围拒绝。

分角色操作步骤见 [guides/](./guides/) 目录（每个角色一份）。

---

## 2. 线索、问卷与商机

### 2.1 线索状态（leads.status）

| 状态 | 含义 | 是否计入有效线索 |
| --- | --- | --- |
| `new` / `unassigned` | 新建 / 待认领 | 是（按统计口径） |
| `assigned` | 已分配到人 | 是 |
| `contacted` | 已联系 | 是 |
| `qualified` | 已合格（已转商机或具备转商机条件；旧 `converted` 已并入此状态） | 是 |
| `disqualified` | 不合格（含仲裁判定重复） | 否 |
| `lost_lead` | 线索流失（需填原因，不自动回公共池） | 否 |

关键规则（`apps/backend/src/project/routes.js`、`prospect-service.js`）：

- 线索可由店员/店长创建；认领走 `POST /leads/:id/claim`，归属变更（认领/转移）仅店长与管理员可操作并留审计。
- 跟进记录走 `POST /leads/:id/followups`；线索联系人信息变更会同步关联客户。
- 同一手机号录线索不会硬拦截：系统自动匹配客户档案并回填；若该客户已有在途商机，新线索进入**重复机会仲裁**（`duplicate_arbitration_pending`），店长判定「重复」则新线索置 `disqualified`，判定「独立」才可继续转商机。

### 2.2 转商机的唯一正门：资格问卷

- 接口：`POST /pv/api/erp/project/leads/:id/qualify`（店员、店长可用）。
- 系统校验线索信息完整度与五维意愿问卷，问卷总分自动映射 **A/B/C/D 商机等级**（等级配置在「商机等级」菜单维护），并创建 `prospects` 记录（`lead_id` 唯一，一条线索最多一个商机）。
- 常见拦截码：`lead_info_incomplete`（线索资料不全）、`prospect_quiz_required`（问卷未完成）、`prospect_exists`（该线索已有商机）、`duplicate_arbitration_pending`（重复机会仲裁未决）。
- **旧侧门已关闭**：`POST /leads/:id/convert`（曾经直接建客户并插入一条 `won` 商机）现在对所有登录用户返回 **410 `lead_convert_deprecated_use_qualify`**。前端「转为客户」旧弹窗与死代码已删除。原因：它绕过问卷、完整度与重复仲裁，会制造无订单的虚假成交和错误业绩。

### 2.3 商机状态机（prospects.status，VARCHAR 应用层枚举）

来源：`prospect-service.js` 中 `PROSPECT_STATUS = ['in_progress','quoted','negotiating','won','lost','on_hold']`。

| 状态 | 含义 | 进入方式 |
| --- | --- | --- |
| `in_progress` | 跟进中 | 问卷合格后自动创建 |
| `quoted` | 已报价 | 创建/提交报价后推进 |
| `negotiating` | 谈判中 | 销售推进 |
| `on_hold` | 暂缓（需填原因 `on_hold_reason`） | `POST /prospects/:id/hold`；恢复改回 `in_progress` |
| `won` | 已成交 | ① **订单确认时自动赢单**（推荐，见 3.3）；② 手动 `POST /prospects/:id/win` |
| `lost` | 已丢单（需填原因 `lost_reason`，记录 `lost_at`） | 手动丢单；**已丢单商机不会被订单确认自动覆盖重开**，需人工处理 |

其他规则：

- 商机有唯一归属 `owner_user_id`；业绩归属默认取商机跟进人。
- 手动赢单时系统做两项一致性检查并在响应 `warnings` 中返回（前端会弹黄色警告，不阻断）：
  - `win_without_order`：没有任何非取消销售订单；
  - `won_amount_differs_from_order`：赢单金额与首张有效订单金额差异 > 1（附带订单号、订单金额、赢单金额）。
- 商机成交优先沿用线索已关联的 `customer_id`，不会重复建客户档案。

---

## 3. 报价、订单与自动赢单

### 3.1 报价与审批

- 报价挂在项目下：`POST /projects/:id/quotes`（店员/店长），审批 `POST /projects/:id/quotes/:quoteId/approve` **仅店长**（`managers = roles('store_manager')`，admin 隐式放行）。
- 驳回必须填写原因；审批通过后报价锁定（版本化，合并报价保留版本记录）。
- 报价审批是签约/转订单的前置；审批中心与项目详情内均可处理。

### 3.2 销售订单（sales_orders）

接口权限（`apps/backend/src/sales/routes.js`）：

| 操作 | 接口 | 权限 |
| --- | --- | --- |
| 列表/详情/汇总 | `GET /sales/orders...` | 店长、店员 |
| 新建零售单 | `POST /sales/orders` | 店长、店员 |
| 报价转订单 | `POST /sales/orders/from-quote` | 店长、店员 |
| **确认订单** | `POST /sales/orders/:id/confirm` | **仅店长**（admin 放行） |
| 作废订单 | `POST /sales/orders/:id/cancel` | 店长、店员 |
| 物理删除 | `DELETE /sales/orders/:id` | 仅 admin，且仅限已作废、零收款等安全条件 |

业务规则：

- **零售单**：必须选择已有客户；不允许携带 `prospect_id`（携带即违规，测试用例锁定）。门店零售开单即收款（定金/全额收款流水在开单链路生成，状态直接 `confirmed`），并自动生成项目工单。
- **项目单/报价转单**：从报价与项目继承 `prospect_id`；**一个商机最多一张非取消订单**，重复开单拦截 `prospect_already_ordered`。
- 订单状态：`draft`（草稿）→ `confirmed`（已确认）/ `cancelled`（已作废）。

### 3.3 业绩归属人字段 `sales_user_id`（2026-12-27 新增，迁移 125）

- 迁移文件：[125_sales_order_performance_owner.sql](../apps/backend/database/migrations/125_sales_order_performance_owner.sql)
  - 给 `sales_orders` 增加 `sales_user_id BIGINT UNSIGNED` 与索引；
  - 历史数据回填顺序：`商机 owner → 项目 sales_user_id → 订单 created_by`。
  - **该迁移尚未在任何数据库执行**；上线 dev 库时由迁移 runner 或容器启动自动执行（见第 11 节待办）。若某库手工加过同名列，需跳过/核对。
- 新订单写入规则（`apps/backend/src/sales/service.js`）：
  - 零售单：业绩归**开单人**；
  - 报价转项目单：默认沿用订单原销售；若订单关联商机，则覆盖为**商机跟进人**（`prospects.owner_user_id`，事务内 `FOR UPDATE` 锁定）；
  - 同步更新 `projects.sales_user_id/sales_user_name`。
- 目标统计的个人业绩已从「订单创建人 `created_by`」切换为 `COALESCE(sales_user_id, created_by)`，保证「谁的商机、谁的单，业绩算谁的」，同时兼容历史订单。

### 3.4 订单确认 = 自动赢单（新规则）

`confirmOrder` 在订单置为 `confirmed` 后、提成结算前，于同一数据库事务内调用 `syncProspectWonOnConfirm`：

1. 订单无 `prospect_id`（零售单）→ 不处理；
2. 商机已是 `won` → 返回 `already_won`，不重复写；
3. 商机是 `lost` → **跳过**，返回 `warning: prospect_lost_manual_reopen_required`（不自动覆盖人工丢单）；
4. 其他状态 → 置 `won`、补 `won_at`、`won_amount`（已有非零赢单金额则保留，否则取订单总额），并补写 `leads.converted_at`，写审计 `auto_win_on_order_confirm`。

接口返回新增 `prospect_win` 字段；审计日志可追溯自动赢单。

> 设计理由：过去「手动点成交」与「真实订单/收款」是两套事实，导致无单成交、金额不一致、成交时间漂移。现在以订单确认为成交事实锚点，手动成交保留但只作为补录/特殊场景，并给出一致性告警。

---

## 4. 收款、财务核销与项目结清

代码：`apps/backend/src/finance/routes.js`、`finance/service.js`。

**职责分离（重要）**：

| 动作 | 角色 | 说明 |
| --- | --- | --- |
| 查看应收/收款流水、财务汇总 | 店长、财务 | 店长只看本店 |
| **录入收款** `POST /finance/receipts` | **仅财务 `finance`**（admin 放行） | 录入后为待确认，并通知本店店长 |
| **确认收款/核销** `POST /finance/receipts/:id/confirm` | **仅店长 `store_manager`**（admin 放行） | 确认后应收核销；通知财务 |
| 查看项目财务 | 店长、店员、财务 | 只读 |

收款计划（`project/service.js` `createContractPaymentPlans`）：

- 签订合同时按**可配置的定金比例**生成三期计划：定金 = `depositRatio%`；其余 `(100 - depositRatio)%` 按 **7:3** 拆为进度款、尾款。
- 常见配置定金 30% 时，三期即 **30% / 49% / 21%**（每期默认账期 15 天，可在生成时调整）。
- 销售单定金可在开单链路直接生成「已结清应收 + `confirmed` 收款流水」（`createDepositReceipt`）。

结清与验收闸口：

- 收款确认后若全款收讫，系统检查项目状态；**未完成竣工验收的项目不会自动结清**，而是返回 `settlement_pending.code = acceptance_required_for_settlement`（全款收讫待验收），验收通过后由店长在验收结清阶段执行结清。
- 项目结清（`markSettled`）后自动登记质保单（组件 25 年、逆变器 5 年、施工 2 年，以质保规则数据为准）。
- 收款确认是提成计提的兜底触发点：若订单累计已确认回款达到全额，调用 `settleOrderAfterPayment(trigger='receipt_paid')`；已计提订单命中幂等直接返回。

---

## 5. 提成与月度佣金账单（发钱口径，务必细读）

> 本章描述**当前系统实际会算账/出账单的口径**。提成比例支持按月版本化配置与临时规则策略覆盖，所有数字以 `commission_rules` 表与月度规则接口为准；下列默认值来自 `commission-service.js` 顶部 `DEFAULT_RULE`。

### 5.1 V1 订单提成（正式发放口径之一）

- **触发**：订单确认时尝试结算；未全款则递延（返回 deferred），尾款/收款确认使累计回款达到全额（含容差）后正式计提。幂等：每张订单在 `commission_records` 至多一条有效记录，重复触发返回 `already_allocated`。
- **基数**：**实际回款金额**（不是订单总额；尾款当月才回的，按当月回款口径核算）。
- **默认总费率 2.5%**，拆分：
  - 线索提供人 `provider_share_pct = 16%` → 回款基数的 **0.4%**；
  - 跟进成交人（商机 owner）**84%** → **2.1%**。
- 另有门店**团队提成 1%**，需门店月度成交金额目标达成后发放（`team_commission_rate`，目标门槛与计算在目标模块）。
- 归属判定（`project/sales-rules.js` `resolveCommissionParties`，有 10 个测试场景锁定）：
  1. **零售订单完全不进入个人提成**（无商机、无个人归属拆分）；
  2. 未绑商机的项目工单 → 创建人拿全部个人提成，无线索部分；
  3. 绑商机常规单 → 跟进人 = `prospects.owner_user_id`（2.1%），线索提成唯一归**线索转化操作人** `prospects.converter_user_id`（0.4%，优先于线索提供人 provider）；
  4. 历史商机无转化人记录 → 保守回退线索提供人并打标；
  5. 转化操作人与跟进 owner 为同一人 → 不重复计发线索部分；
  6. 店长全程独立转化 + 下单 → 个人提成豁免，仅拿团队/店长到账提成；
  7. 店长转化但订单由店员下单（非全程独立）→ 不豁免；
  8. 核算基数唯一取实际回款金额；
  9. 店长转化无 owner 线索且本人下单 → 仍判定全程独立并豁免；
  10. 店长代转化但商机归属销售店员 → 不属于店长全程独立，不豁免。
- 退款：V1 记录支持按退款比例冲正（具体以退款审批完成时的冲销记录为准）；店长/管理员可对记录发起**仲裁**（必填原因，保留前后快照）。

### 5.2 店长到账提成（正式发放口径之二）

- 比例：默认 **2.5%**（`manager_receipt_rate`，可在月度规则/V2 参数中配置）。
- 基数：门店当月状态为**已确认 `confirmed`** 的收款金额合计，按收款日期 `received_at`（缺失取确认时间）所在自然月、收款关联的项目/订单所属门店归集。
- 退款金额在快照中**单独列示供审计，但当前不冲减店长提成基数**——这是已知待决策问题（见第 11 节）。
- 一店多店长时会为每位店长各生成一份快照；标准组织形态是一店一店长。

### 5.3 月度佣金账单（定时任务 + 手动触发）

代码：`apps/backend/src/common/scheduled-jobs.js` `runMonthlyCommissionJob`（每月最后一天 23:59 柬埔寨时间自动运行；admin 也可在提成页面手动触发月度账单）。

**2026-12-27 起的账单口径（止血修订）**：

- 员工账单 `total` **只包含**：
  1. `order_commission`：V1 逐单订单提成（含提供人/跟进人拆分）；
  2. `manager_commission`：店长到账提成快照。
- **不再包含** `prospect_commission`（V2 商机聚合结算）。原实现把 V2 的 owner + lead 汇总也加进账单，而 V2 是按商机**全量累计**试算、无月份增量，会与 V1 重复发放且跨月重复累计。相关 `prospect_commission_settlements` 汇总查询已从账单任务移除（V2 的 `runMonth` 计算与店长快照保留）。
- 账单文案明确提示：「商机聚合结算为试算分析台账，暂不参与发放；请勿重复相加」。

### 5.4 V2 商机聚合结算（试算台账，不发钱）

- 页面：「提成与成交量 → 商机结算（聚合提成）」Tab，顶部现有黄色警示条说明其试算性质。
- 它按商机聚合「项目订单 + 关联零售」的有效金额，计算商机归属人 2.1%、线索归属人 0.4%，并生成店长 2.5% 快照；每次生成产生递增版本，旧版本保留为历史版本，可重算、可看计算日志与规则快照。
- **当前禁止**把该 Tab 金额与「订单提成」Tab 或月度账单相加：同一笔业绩在两套口径中重叠。
- 未来切换为正式发放口径的前置条件（未完成，见评审报告路线图）：
  1. 新建增量结算明细表（当月新订单/回款/退款增量 + 累计列），解决全量累计跨月重复；
  2. V1/V2 双跑对账一致；
  3. 明确退款 clawback、店长多店分摊等规则；
  4. 业务负责人（你）书面确认后，才进入发放切换。

### 5.5 提成规则配置

- 入口：「提成与成交量」右上角「月度规则」（仅 admin/店长，历史月份只读）。
- 可维护：个人总费率与提供人占比、团队费率、V2 三比例（owner 2.1 / lead 0.4 / 店长 2.5）。
- 临时规则策略（长期/临时优先级）会覆盖月度默认；策略异常时回退月度规则/默认值，不阻断订单与结算主流程。
- 规则变更只对之后新生成的结算生效；历史结算保留当时快照。

---

## 6. 目标、漏斗指标与 PIP

代码：`apps/backend/src/targets/service.js`、`target-rules.js`；页面「门店目标」。

### 6.1 六类目标与默认值

门店/个人月度目标围绕六项指标（字段与导出一致）：

1. 折算成交单数（`converted_deal`，按当量权重折算）
2. 新增客户数（`new_customer`，按客户当量折算）
3. 有效线索数（`valid_lead`）
4. 新增线索数（`new_lead`）
5. 线索转商机数（`lead_to_prospect`）
6. 商机成交数（`prospect_deal`）
7. 成交金额（`deal_amount`，默认个人目标 **3000 USD**，`target-rules.js DEFAULT_SALES_AMOUNT_TARGET`）

门店金额目标支持 `amount_target_mode = rollup`：门店目标 = 全体在职且计入汇总的店员生效目标之和（无目标行的新人按 3000 兜底）。目标行支持旺季/淡季、目标档位、折算模式（营收当量/装机当量）与调整说明，所有调整保留痕迹。

### 6.2 指标字典（2026-12-27 修正量纲错误）

旧实现的 `conversion_rate = 成交当量加权 ÷ 新增客户当量加权 × 100` 是**量纲错误**（当量除以当量不是转化率，且可能超过 100%）。现已拆分为正确指标：

| 字段（API/导出） | 中文名 | 计算公式（事件月口径） |
| --- | --- | --- |
| `lead_to_prospect_rate`（兼容旧字段名 `conversion_rate`） | **线索→商机率** | 当月转商机数（`prospects.qualified_at` 或合格事件落在当月）÷ 当月新增线索数 × 100 |
| `prospect_win_rate` | **商机赢单率** | 当月赢单数 ÷（当月赢单 + 当月流失 `lost_at`）× 100 |
| `lead_cohort_conversion_rate` | **同期群线索转化率** | 当月新建线索中已生成商机的数量 ÷ 当月新建线索总数 × 100（跨月追踪同一批线索） |
| `avg_deal_equivalent_per_customer` | **客均成交当量** | 成交当量加权 ÷ 新增客户当量加权（替代旧的错误“转化率”） |
| `prospect_lost_count` | 当月流失商机数 | `lost_at` 落在当月 |
| `lead_cohort_total/converted` | 同期群线索数 / 已转商机数 | 同上 |

个人维度的漏斗查询带 `leads.owner_user_id` / `prospects.owner_user_id` 过滤；门店维度不带个人过滤。

前端展示位置：

- 「门店目标」汇总页新增「漏斗质量指标（参考）」四卡片：线索→商机率、商机赢单率、同期群转化率、客均成交当量；列表列名改为「线索→商机率（基准/实际）」。
- 「概览」Dashboard 的转化卡片改为线索→商机率，并显示转商机/新增线索与商机赢单率（赢/失）。
- CSV 导出同步增加流失数、赢单率、同期群、客均当量列。
- 基准 `baseline_conversion_rate` 仅是管理员维护的**参照值**，不参与提成与 PIP。

> 注意：历史月份的实际值按新口径实时重算，因此上线后看到的历史“转化率”数字会与旧版本不同——这是修正，不是数据丢失。

### 6.3 PIP（绩效改进）

- 评估服务：`targets/performance-service.js`，每月 1 日 00:20 评估上月；当前 PIP 达标判定主要考核 **deal_amount（成交金额）**（3000 门槛，新人按新人指标，豁免月份按配置排除/参与）。
- 阶段：预警（1 个月未达）→ 评估（2）→ 帮扶（≥3）→ 满 3 月且帮扶无效进入「可回收」；连续未达月数同月幂等、紧邻月 +1、断月重置。
- 目标与 PIP 的更多待改进项（反向漏斗测算、新人 ramp 自动折算、团队奖金池悬崖改线性等）见第 11 节与评审报告。

---

## 7. 项目交付、库存、售后、采购与供应商

### 7.1 项目状态主链

```text
created 待勘测 → surveying 勘测中 → surveyed 已勘测 → quoted 已报价
→ contracted 已签约 → material_issued 已领料 → constructing 施工中
→ constructed 施工完成 → accepted/grid_connected 已验收/已并网 → settled 已结清
```

- 勘测：店长/管理员指派电气或结构工程师；工程师填写屋面类型/面积/状况、电网相数、表号等勘测数据。
- 领料：店员/店长/仓库可创建领料单（`POST /inventory/issues`，通知店长审批）；**审批与出库**仅店长、仓库、admin（`managers`）；出库扣减库存并归集项目成本，出库后通知施工队长。
- 库存：库存调整、流水查询为店长/仓库/admin；工程师/队长可查看领料单；财务对项目领料记录只读。硬删除库存/流水/领料单仅 admin（清理错误数据）。
- 施工：店长/管理员指派队长与班组；队长提交施工日志（进度、内容、照片）与完工日期。
- 验收/并网：店长/管理员录入；全款 + 验收满足后结清，自动质保。

### 7.2 售后

- 店长/店员基于客户档案创建服务请求（可关联项目），店长/管理员派工给工程师。
- 工程师仅见指派给本人的售后工单，上门后填写处理方案、人工费、材料费并关闭。

### 7.3 采购与供应商（独立域，详见专项文档）

- 采购专员菜单：经销商报价、报价对比、报价审批、成本价管理、采购业务属性；供应商主数据与供货价审批为 admin；供应商账号登录后仅见「供应商产品」（改价需 admin 审批）。
- 现有专项文档：[procurement/ROLE_PERMISSION_MATRIX.md](./procurement/ROLE_PERMISSION_MATRIX.md)（权限矩阵）、[procurement/API.md](./procurement/API.md)（接口与报价流转）、[procurement/DATABASE_SCHEMA.md](./procurement/DATABASE_SCHEMA.md)（表结构）。供应商门户目前没有独立文档，操作说明见 [guides/10-supplier.md](./guides/10-supplier.md)。

---

## 8. 关键权限矩阵（后端真实挂载）

| 操作 | 店员 | 店长 | 财务 | 仓库 | 工程师/队长 | 采购 | 供应商 | admin |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 线索/商机/客户读写（本人/本店范围） | ✅ | ✅ 本店 | — | — | 看板只读相关 | — | — | ✅ |
| 线索认领/问卷转商机/手动赢单 | ✅ | ✅ | — | — | — | — | — | ✅ |
| 线索转移、重复仲裁、离职移交 | — | ✅ | — | — | — | — | — | ✅ 跨店 |
| 报价创建 | ✅ | ✅ | — | — | — | — | — | ✅ |
| 报价审批 | — | ✅ | — | — | — | — | — | ✅ |
| 销售订单创建/报价转单/作废 | ✅ | ✅ | — | — | — | — | — | ✅ |
| 订单确认 | — | ✅ | — | — | — | — | — | ✅ |
| 收款录入 | — | — | ✅ | — | — | — | — | ✅ |
| 收款确认核销 | — | ✅ | — | — | — | — | — | ✅ |
| 领料申请 | ✅ | ✅ | — | ✅ | — | — | — | ✅ |
| 领料审批/出库/退料/库存调整 | — | ✅ | — | ✅ | — | — | — | ✅ |
| 勘测/施工日志/完工 | — | 指派 | — | — | ✅ 本人任务 | — | — | ✅ |
| 售后工单处理 | 创建 | 派工 | 只读 | — | ✅ 本人工单 | — | — | ✅ |
| 采购报价/成本/属性 | — | — | — | — | — | ✅ | — | ✅ |
| 供货价审批/供应商主数据/账号权限 | — | — | — | — | — | — | — | ✅ |
| 供应商产品维护 | — | — | — | — | — | — | ✅ 本户 | ✅ |
| 月度规则/佣金账单触发 | — | ✅ 本店 | — | — | — | — | — | ✅ |
| 门店/个人目标维护 | 查看本人 | ✅ 本店 | — | — | — | — | — | ✅ |
| 物理删除业务数据 | — | — | — | — | — | — | — | ✅（安全条件内） |

> 表中“—”表示后端路由未授权；页面也会隐藏对应入口。所有跨店访问由 `storeFilter`/`assert*Writable` 等数据范围校验拦截。

---

## 9. 常见错误码与处置

| 错误码 / 提示 | 含义 | 处理 |
| --- | --- | --- |
| `lead_convert_deprecated_use_qualify` (410) | 调用已下线的旧线索直接转客户接口 | 前端改用「转为商机」并完成问卷；旧脚本需升级 |
| `lead_info_incomplete` | 线索必填资料不全 | 补全联系人/电话等后再提交 |
| `prospect_quiz_required` | 五维问卷未完成 | 完成问卷评分 |
| `prospect_exists` / `duplicate_arbitration_pending` | 线索已有商机 / 重复机会仲裁未决 | 打开商机或等待店长仲裁 |
| `prospect_already_ordered` | 该商机已有有效销售订单 | 走原订单；确需重开先作废原订单 |
| `prospect_already_won` | 商机已是成交状态 | 无需重复操作 |
| `order_not_draft` | 订单状态不允许该编辑/作废动作 | 刷新查看当前状态；确认仅店长可执行 |
| `quote_not_approved` | 报价未审批通过，不能转单/签约 | 联系店长在审批中心处理 |
| `receipt_finance_only` | 非财务角色尝试录入收款 | 由财务账号录入 |
| 收款确认后 `acceptance_required_for_settlement` | 全款已收但项目未竣工验收 | 先完成验收，再由店长执行结清 |
| `order_delete_has_payment` | 订单已有收款，禁止删除 | 只能作废并走红冲/退款流程 |
| `user_handover_required` | 停用销售前未完成离职移交 | 店长/admin 先执行离职移交 |
| `project_order_already_linked` / `order_already_linked_to_other_prospect` | 商机-订单映射冲突 | 先在原商机解绑（仅店长/admin） |

---

## 10. 2026-12-27 修订记录（本轮代码改动）

| # | 改动 | 文件 |
| --- | --- | --- |
| 1 | 月度佣金账单移除 V2 商机聚合金额，只发 V1 订单提成 + 店长到账提成；账单文案加口径说明 | `apps/backend/src/common/scheduled-jobs.js` |
| 2 | 订单确认事务内自动赢单、补线索转化时间、写审计；已流失商机不自动重开 | `apps/backend/src/sales/service.js`（`syncProspectWonOnConfirm`、`confirmOrder`、转单业绩归属、零售归属开单人） |
| 3 | 手动赢单增加「无订单 / 金额不一致」告警，前端两个商机视图弹出提示 | `apps/backend/src/project/prospect-service.js`；`ProspectsView.vue`、`SalesActivityView.vue` |
| 4 | 新增订单业绩归属字段与历史回填迁移 | `apps/backend/database/migrations/125_sales_order_performance_owner.sql` |
| 5 | 目标个人业绩改用 `COALESCE(sales_user_id, created_by)`；修正转化率量纲错误，新增线索→商机率/赢单率/同期群率/客均当量；CSV 导出同步 | `apps/backend/src/targets/service.js`；`MonthlyTargetsView.vue`、`DashboardView.vue`；en/km 词典 |
| 6 | 旧线索转客户侧门后端返回 410，前端删除死代码弹窗 | `apps/backend/src/project/routes.js`；`LeadsView.vue` |
| 7 | 提成页 V2 Tab 增加「试算口径、暂不发放、禁止相加」警示 | `CommissionsView.vue` |
| 8 | 收尾修复：目标汇总 `actual` 透传 `*_count/lead_cohort_*` 原始字段（此前漏斗卡片与看板副标题取不到数）；看板在「本月未设门店目标」时也展示线索漏斗参考行；目标表新列宽 250 防止表头截断 | `apps/backend/src/targets/service.js`；`DashboardView.vue`、`MonthlyTargetsView.vue` |

验证（2026-12-27 收尾）：

- 后端 5 个改动文件 `node --check` 通过；`npm run test:rules` 54/54、`npm run test:commission` 36/36 通过；前端 `vite build` 两次成功（13.3s / 14.9s）；编辑器诊断 0。
- 迁移 125 已在**本地 dev 库 `solar_erp`** 执行成功（本地库当时 0 张销售单，回填 0 行，列与索引已建）；执行前发现 124 文件在本地早期执行后又定稿导致 `schema_migrations` 校验和漂移，已逐项核对 124 的全部表/列/索引/种子均在库后，仅对本地库重盖校验戳，未改任何结构。
- 浏览器实测（临时管理员账号与临时目标行，验证后均已删除，库恢复原状）：
  - 桌面 1440×900 无头 Chrome：目标页「漏斗质量指标」4 卡片三等列 3+1、数值与副标题正确（28.57%、2/7、同期群 2/7），列表列头「线索→商机率（基准/实际）」完整显示；看板目标卡四等列，显示 28.57% / 基准 25.00% 与「转商机 2 / 新增线索 7 · 赢单率 0%（赢 0 / 失 0）」。
  - 手机视口 376px：目标卡片单列堆叠、看板两列、未设目标时漏斗参考行正常，均无横向溢出/重叠，控制台无 error（仅有既有的 ElTag 空 type warning，非本轮引入）。
  - 提成页 V2/商机结算 Tab 黄色试算警示存在；线索详情仅保留「转为商机（问卷）」与「移交线索」，旧「转为客户」弹窗与入口已无。
- 注意：本地 `egg-bin dev` 的文件监听不覆盖 `apps/backend/src`，改后端代码后需重启或 `touch apps/backend/app/router.js` 触发 worker 重载（本次采用后者）。

---

## 11. 待办与待你（业务负责人）决策的事项

### 11.1 上线前技术待办

1. **迁移 125 上线**：本地 dev 已执行并核对；UAT/生产按部署流程（容器启动自动迁移或 DBA 执行），**生产必须等你明确指令**。UAT 若也存在 124 校验和漂移，需先核对 124 对象齐全再重盖校验戳，迁移器遇到 checksum changed 会直接中断。
2. 迁移后抽查：`sales_orders.sales_user_id` 空值数、零售单归属、商机单与 `prospects.owner_user_id` 一致性（本地无单据，未验证真实回填分布）。
3. 本轮改动**尚未 git commit**，按你的习惯先在 dev 验收，再决定走 uat / main。

### 11.2 涉及钱与制度、需要你拍板的设计项（代码尚未改）

以下来自 [评审报告](./REVIEW_SALES_FLOW_COMMISSION_TARGETS_20261226.md)，属于“大激励制度”改动，我没有在本轮擅自实现：

1. **提成里程碑释放**：当前全款到账才计提；是否改为定金/交付/全款分段释放，比例多少？
2. **退款 clawback**：V1 已有按比例冲正基础，但跨月退款如何从当月工资追溯、店长 2.5% 基数是否扣减退款，需要明确制度。
3. **毛利系数/价格红线**：是否用 `products.cost_price/gross_margin`（迁移 096 已有字段）给低毛利单加系数或审批红线。
4. **零售 SPIFF**：零售当前无个人提成，是否设置单件/单固定奖励。
5. **目标反向漏斗测算器**：由金额目标反推需要多少线索/商机；新人 ramp 自动折算（建议第 1/2/3 月按 50%/75%/100%）；店员目标 ±10% 分级授权。
6. **团队奖金池**：当前 100% 门槛悬崖（不达标全没）建议改线性释放 + 按贡献分配。
7. **一店多店长**：2.5% 是每位店长发全额还是按比例分摊，需制度确认（当前每位各一份快照）。
8. **V2 转正路线**：增量结算明细表 + 双跑对账 + 增量列（当月新增/回款/退款），完成前 V2 仅试算。
9. **商机状态机收敛与停滞预警**：`quoted/negotiating/on_hold` 的停留时长预警、自动回收规则。

### 11.3 已知文档漂移（本轮已加指引，后续可安排重写）

- [SALES_CLERK_OPERATIONS.md](./SALES_CLERK_OPERATIONS.md) 仍以旧「转客户 converted」流程为主线，已在顶部标注以本手册与店员指南为准。
- [ROLE_BUSINESS_FLOWS.md](./ROLE_BUSINESS_FLOWS.md) 第 11.7 节「个人提成以 won_amount 为基数」等描述已被第 5 章的回款口径取代。
- [commission/OPERATIONS.md](./commission/OPERATIONS.md) 中「一商机 N 张零售单」「订单确认即计提」等表述与现行规则（零售脱钩、全款闸口+回款触发）有漂移，已在顶部加修订说明。

---

## 12. 文档地图

**权威口径**

- 本手册：[BUSINESS_MANUAL.md](./BUSINESS_MANUAL.md)
- 问题评审与路线图：[REVIEW_SALES_FLOW_COMMISSION_TARGETS_20261226.md](./REVIEW_SALES_FLOW_COMMISSION_TARGETS_20261226.md)

**分角色使用指南（[guides/](./guides/)）**

- [01 系统管理员](./guides/01-admin.md)
- [02 店长](./guides/02-store-manager.md)
- [03 门店店员](./guides/03-store-clerk.md)
- [04 财务](./guides/04-finance.md)
- [05 仓库管理员](./guides/05-warehouse.md)
- [06 电气工程师](./guides/06-electrical-engineer.md)
- [07 结构工程师](./guides/07-structural-engineer.md)
- [08 施工队长](./guides/08-construction-captain.md)
- [09 采购专员](./guides/09-procurement-specialist.md)
- [10 供应商](./guides/10-supplier.md)

**专项与历史文档**

- 提成 V2 设计：[commission/COMMISSION_V2_DESIGN.md](./commission/COMMISSION_V2_DESIGN.md)、操作：[commission/OPERATIONS.md](./commission/OPERATIONS.md)
- 销售流转与提成规则：[SALES_TRANSFER_COMMISSION_RULES.md](./SALES_TRANSFER_COMMISSION_RULES.md)
- 商机看板 PRD：[PRD_SALES_OPPORTUNITY_KANBAN.md](./PRD_SALES_OPPORTUNITY_KANBAN.md)
- 全角色流程（历史详版）：[ROLE_BUSINESS_FLOWS.md](./ROLE_BUSINESS_FLOWS.md)
- 店员旧版操作手册（部分过时）：[SALES_CLERK_OPERATIONS.md](./SALES_CLERK_OPERATIONS.md)
- 采购权限矩阵：[procurement/ROLE_PERMISSION_MATRIX.md](./procurement/ROLE_PERMISSION_MATRIX.md)
- 部署：[DEPLOY.md](../DEPLOY.md)
