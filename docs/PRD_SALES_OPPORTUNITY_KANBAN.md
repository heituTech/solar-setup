# 销售商机看板 产品需求文档（开发版）

- 文档版本：v1.0（2026-12-25，基于 www.heitu.tech/erp 实测 + 本地仓库 HEAD `d620023` 源码核对）
- 适用系统：光伏 ERP（前端 `apps/frontend`，后端 `apps/backend`，接口前缀 `/pv/api/erp`）
- 关联文档：[ROLE_BUSINESS_FLOWS.md](./ROLE_BUSINESS_FLOWS.md)、[SALES_CLERK_OPERATIONS.md](./SALES_CLERK_OPERATIONS.md)
- 本次验证测试数据（均可识别为 E2E 数据，验收后可清理）：
  - 线索 `LD20261225-0001` → 客户 `CUS0042`（id 990804）→ 商机 `PS0004`（数字 id 990906，A级 100 分，预计金额 12000）
  - 零售订单 `SO20261225-0001`（id 990815，$68.57，已确认）
  - 项目订单（均绑定 PS0004/CUS0042，终态均 settled）：
    - `PJ202612-0019`（id 990502）：勘测 + 双角色报价审批 + 合同 `CT202612-0003` + 三期收款；因财务收据确认触发自动结清，未走施工/验收（见附录 A 问题 P3）。
    - `PJ202612-0020`（id 990503）：**完整全链验证单**——合同 `CT202612-0004`（$1,404.60）、综合报价 `QT202612-0009` v2 approved、验收单 `AC20261225-0001`（passed/已并网）、质保 `WT202612-0004`、回访 3 条（2027-01-01 / 01-24 / 06-23）。
    - `PJ202612-0021`（id 990504，全程 UI 验证）、`PJ202612-0022`（id 990505，复现签约前工期 UI 死锁）。
  - 售后工单 `TK20261225000003`（id=4，详见售后工单看板 PRD）。
  - 测试账号（密码统一 `test123456`，门店 SolarHub Kampot id=3）：`test.sales`(uid68 店员)、`test.manager`(uid69 店长)、`test.struct`(uid70 结构工程师，工程师档案 ENG0006)、`test.electric`(uid71 电气工程师，档案 ENG0007)、`test.crew`(uid72 施工队长)。

---

## 1. 背景与目标

### 1.1 背景
- 系统现有「商机管理」列表页（`/erp/prospects`，`ProspectsView.vue`），仅支持表格 + 筛选，无状态列看板与拖拽。
- 菜单「工作台 → Kanban」实际指向 **`/sales/activity`**，渲染的是 `SalesActivityView.vue`（D3 组织树/人员分组页，数据来自 `GET /org-chart/kanban`），**不是状态看板，前端不存在 `/kanban` 路由或 `Kanban*.vue` 组件**。菜单名与实际功能名实不符。
- 商机是线索转化、零售订单、项目订单的共同上游；实测同一商机可同时绑定 1 个零售订单与多个项目订单（`sales_orders.prospect_id`、`projects.prospect_id` 均为普通可空外键，无唯一约束；另有多对多 `prospect_order_links` 用于提成归属）。

### 1.2 目标
1. 新增**以商机状态列为骨架、可按人员/等级/门店泳道分组**的销售商机看板，支持卡片快速识别、筛选、下钻与高频流转操作。
2. 看板所有数据与操作**复用现有商机接口与详情抽屉**，不新造业务状态机；后端仅补充看板聚合/筛选/排序所必需的接口与字段。
3. 明确拖拽流转的合法动作、审批分叉（流失需店长审批、赢单走成交接口）与错误反馈。
4. PC 与移动端均可用（移动端不强制拖拽，提供等价操作菜单）。

### 1.3 非目标（本期不做）
- 不改造线索（leads）自身的 7 态看板；本期仅在看板顶部提供线索漏斗摘要与跳转。
- 不替代商机列表页、详情页、审批中心、提成模块。
- 不做商机自定义工作流/BPM、不做卡片自定义字段。
- 不强制收紧后端状态机（是否新增服务端强校验见 §11 待确认 Q2）。
- 不涉及采购报价审批（供应商供货价体系，独立模块）。

---

## 2. 名词与状态映射（开发直接使用）

### 2.1 商机状态 `prospects.status`（6 值，权威枚举）

| 原值 | 中文 | 看板列 | 列默认是否展示 | 说明 |
|---|---|---|---|---|
| `in_progress` | 进行中 | 进行中 | 是 | 新建/转商机后的初始态 |
| `quoted` | 已报价 | 已报价 | 是 | 已产生报价（系统不自动回写，由业务动作/手工状态维护） |
| `negotiating` | 谈判中 | 谈判中 | 是 | 议价/条款谈判 |
| `on_hold` | 暂缓 | 暂缓 | 是 | 可带 `on_hold_reason` |
| `won` | 已成交 | 已成交 | 是（右侧折叠列或开关） | 写 `won_at`、`won_amount`，自动补建/关联客户 |
| `lost` | 已流失 | 已流失 | 否（开关「显示已流失」后展示） | 店员发起需店长审批，通过后才落 `lost`，写 `lost_reason`、`lost_at` |

> 注意：列表接口 `GET /project/prospects` **默认排除 `lost`**，需显式 `status=lost` 或 `include_lost=1`。看板首屏取数必须带 `include_lost=1` 或对 lost 列单独请求，否则流失列永远为空。

### 2.2 相关上游：线索状态（仅用于漏斗摘要，不建列）
`new 新建 / unassigned 未分配 / assigned 已分配 / contacted 已联系 / qualified 已合格 / disqualified 不合格 / lost_lead 流失线索`。
- 线索无严格前后置状态机矩阵，任意合法枚举值均可写；仅 `qualified` 强制要求负责人。
- `new / unassigned / assigned` 存在语义重叠，看板漏斗统计口径必须与产品确认（建议按 `claim_stage + status + owner_user_id` 组合去重，见 §11 Q5）。

### 2.3 关联订单（卡片需聚合展示，非互斥）
- 零售订单 `sales_orders.status`：`draft 草稿 / confirmed 已确认 / cancelled 已作废`。
- 项目订单 `projects.status`（13 态）：`created 待勘测 / surveying 勘测中 / surveyed 已勘测 / quoted 已报价 / contracted 已签约 / material_issued 已领料 / constructing 施工中 / constructed 施工完成 / accepted 已验收待并网 / grid_connected 已并网 / settled 已结清 / closed 已闭环 / cancelled 已作废`。
- 卡片只需展示订单类型 + 单号 + 状态标签 + 金额，点击新窗口打开对应详情（`/erp/sales/orders` 列表详情或 `/erp/projects/:id`）。

---

## 3. 用户角色与数据权限

### 3.1 角色与看板能力（以系统真实鉴权为准，前端不做越权数据假设）

| 角色 | 查看看板 | 拖拽/快捷流转 | 赢单 | 流失 | 改派负责人 | 看全部门店 |
|---|---|---|---|---|---|---|
| `admin` | 全部 | 全部 | 可（PATCH 直改 won 也会走成交逻辑） | 直接生效 | 可以 | 是，可按门店筛选 |
| `store_manager` 店长 | 本店（线上实测） | 本店商机 | 可 `POST /:id/win` | 直接生效（PATCH `lost` 或流失接口） | 可以，限本门店店员/店长 | 否 |
| `store_clerk` 销售/店员 | **口径存在争议，见下** | 仅可写本人负责商机（源码 `assertProspectWritable`） | `POST /:id/win`（本人） | **只能提交流失申请**，生成 `prospect_loss_requests(pending)`，由同店店长在审批中心裁决 | 不可 | 否 |
| 结构/电气工程师、施工队长等 | 默认无商机菜单（实测菜单仅概览/项目/售后/AI/消息） | 无 | — | — | — | — |

### 3.2 ⚠️ 线上实测与本地源码的数据范围差异（必须先裁决，再开发）
- 本地 HEAD 源码 `common/scope.js` + `prospectFilter` 设计：**店长=本店；店员=仅 `owner_user_id = 自己`**。
- 但在 www.heitu.tech 实测（2026-12-25，test.sales uid68 登录）：`GET /project/prospects` 返回了门店 3 全部 3 条商机（含 owner=13 的 PS0002/PS0003），`GET /project/leads` 返回全店 8 条线索（owner=13/15）。
- 结论：**线上部署版本的店员数据范围是「全店」或线上 commit 旧于/异于 HEAD**。看板必须直接使用列表接口返回的数据渲染，不得在前端自行按 owner 过滤；最终口径（本人 vs 全店）由产品/业务确认后，以后端 scope 统一为准，看板与列表/组织看板保持一致。

### 3.3 审批与通知
- 流失审批业务类型 `bizType=prospect_loss`，审批中心 `approvals`，仅同店店长可决（admin 可决）；列表接口已返回 `pending_loss_request_id`，卡片据此显示「流失审批中」并禁用再次流失。
- 赢单、改派、订单创建等动作的通知复用现有消息中心，看板不另建通知通道。

---

## 4. 页面结构与信息架构

### 4.1 路由与菜单（建议）
- **新增路由 `/sales/kanban`**，页面组件建议 `apps/frontend/src/views/sales/SalesKanbanView.vue`（或 `prospects/ProspectKanbanView.vue`），菜单「销售管理 → 商机看板」，权限点复用 `page:prospects`（不新增页面权限，避免角色权限迁移）。
- 现有「工作台 → Kanban」（`/sales/activity`）**保留不动**，建议菜单改名为「组织销售看板」或「人员看板」，消除「Kanban 名不副实」问题（改名属低风险文案调整，需产品确认）。
- 商机列表页 `/erp/prospects` 保留，列表/看板两种视图长期并存，筛选条件尽量同步到 URL query，便于分享。

### 4.2 页面布局（自上而下）
1. **页头**：标题「销售商机看板」；视图切换 `看板 | 列表`（切列表跳 `/erp/prospects` 并保留筛选）；主操作 `+ 新建商机`（复用现有新建弹窗）。
2. **漏斗摘要条（可选一期）**：线索总数 / 已合格 / 转商机数 / 商机总额 / 加权金额 / 本月赢单额，点击数字跳转对应列表（带预设筛选）。数据来自 §7.3 统计接口。
3. **筛选栏**：关键字、门店（仅 admin）、负责人、商机等级、状态（列显隐）、预计金额区间、创建时间区间、是否已绑订单；右侧 `保存为常用视图`（二期）、`刷新`、`密度切换`。
4. **泳道切换**：不分组（默认）/ 按负责人 / 按等级（A/B/C/D）/ 按门店（仅 admin）。泳道可折叠，折叠态显示行汇总数与金额。
5. **看板列区**：6 列（lost 默认隐藏），横向滚动；每列：列名 + 数量 + 金额合计（折行显示，如 `12 张 · $48,200`）+ 卡片容器 + 列底 `+` 快捷新建（自动带入该列状态，若该状态允许手工新建）。
6. **卡片详情抽屉**：复用/抽取商机详情抽屉（现 `ProspectsView.vue` / `SalesActivityView.vue` 内抽屉），看板不重写详情。

### 4.3 看板列定义

| 列 | 投放状态 | 列头主题色（建议） | 列内默认排序 | 空列文案 |
|---|---|---|---|---|
| 进行中 | `in_progress` | 蓝 | 等级升序（A 在前）→ 分数降序 → 更新时间倒序 | 暂无进行中商机 |
| 已报价 | `quoted` | 青 | 报价金额倒序 → 更新时间倒序 | 暂无已报价商机 |
| 谈判中 | `negotiating` | 橙 | 更新时间倒序 | 暂无谈判中商机 |
| 暂缓 | `on_hold` | 灰 | 暂缓时间倒序 | 暂无暂缓商机，需填写原因 |
| 已成交 | `won` | 绿 | 成交时间倒序 | 暂无成交商机 |
| 已流失 | `lost` | 红/灰 | 流失时间倒序 | 暂无流失商机（默认隐藏） |

> 排序仅作用于前端展示顺序；一期不做列内手动排序持久化（表无 `sort_order` 字段）。若业务要求拖拽排序，见 §7.4 新增字段。

---

## 5. 卡片设计

### 5.1 卡片信息层级（PC）
1. 第一行：商机编号 `PS0004`（等宽、弱化、可复制）+ 等级徽章 `A·100`（A 红/金、B 橙、C 蓝、D 灰，颜色复用现有等级体系）。
2. 第二行（标题，最多 2 行）：商机名称 `name`；无名称时用客户名/线索联系人兜底。
3. 第三行（金额行）：
   - 进行中/谈判/暂缓：预计金额 `expected_amount`（主），已报价则追加 `报价 $quoted_amount`；
   - 已成交：成交金额 `won_amount`（绿色）；
   - 金额未填显示 `未填金额`（虚线灰字，点击可快速补录，走 `PATCH /prospects/:id {expected_amount}`）。
4. 第四行（标签行，按需出现）：
   - 来源 `source` 中文（public_pool 公海/store_visit 到店/field 外勤/referral 转介绍/online 线上/other 其他）；
   - `暂缓原因` / `流失审批中(pending_loss_request_id)` / `流失原因`；
   - 订单绑定徽标：`零售 SO… 已确认`、`项目 PJ… 勘测中`（多单时显示 `订单 2`，hover/点击展开 `GET /prospects/:id/order-links`）；
   - 超时/预警（二期，如 N 天未跟进）。
5. 第五行（底部）：负责人头像+姓名（`owner_user_name`，无负责人显示 `未分配` 红色虚线头像）、门店名（admin 多店时）、预计成交日期（**字段当前不存在，见 §7.4 Q3**；未上线前不展示或展示创建日期）、更新时间相对时间。
6. 卡片 hover：右上角快捷操作 `⋯`（编辑、写跟进、赢单、流失、暂缓、改派、查看订单、删除——按权限显隐）。
7. 拖拽时卡片半透明，目标列高亮并显示插入位置线；不允许的目标列显示禁止光标与原因 toast。

### 5.2 卡片字段与数据来源（现有接口可直接获得）
`GET /project/prospects` 返回 `pr.*` + `store_name` + `lead_no` + `customer_code` + `customer_address` + `pending_loss_request_id`。
`prospects` 表可用字段（源码核对）：`prospect_no, name, status, expected_amount, quoted_amount, won_amount, owner_user_id, owner_user_name, store_id, level_id, level_name, level_score, source, lost_reason, on_hold_reason, lead_id, customer_id, created_by, qualified_at, won_at, lost_at, created_at, updated_at`。
- 卡片客户名：若 `pr.*` 含客户名称快照则直接用；否则用 `customer_id` 批量补 `GET /customers/:id` 或要求列表接口补 `customer_name`（建议后端在列表 SQL 中 `LEFT JOIN customers` 补 `c.name AS customer_name`，与现有 `customer_code/customer_address` 同批加上）。
- 订单徽标：一期可用 `GET /prospects/:id/order-links` 逐卡片懒加载（卡片进入视口时请求，注意并发与缓存）；**推荐后端在列表接口增加 `order_summary` 聚合字段**（零售/项目各一条 `{type,order_no,status,amount}`，最多展示 3 条 + `more_count`），避免 N+1。

### 5.3 移动端卡片
- 单列卡片流 + 顶部横向列锚点 chips（点击平滑滚动到对应列），或横向滑动列（每列宽 82vw，一次露出 1.2 列）。
- 不提供拖拽；卡片底部放主操作按钮（`推进阶段` 弹出 ActionSheet 选择目标状态）与 `详情`。
- 金额、等级、负责人三要素必须在首屏可见。

---

## 6. 交互与流转规则（开发核心）

### 6.1 进入看板的数据加载
1. 并行请求：`GET /project/prospects?page=1&page_size=200&include_lost=1&<筛选>`（看板一期单页上限 200；超过时列内底部提示「仅显示前 200，请用筛选缩小范围」或改游标分页）与 `GET /project/prospects/kanban/stats`（§7.3）。
2. 前端按 `status` 分桶；`lost` 列默认不渲染但数据预取（或开关打开时再请求 `status=lost`）。
3. 卡片订单摘要走聚合字段或视口懒加载；切换筛选/泳道重新请求（请求可取消，避免竞态）。
4. 加载态：列骨架屏；失败：整页错误态 + 重试；单列失败：列内错误 + 重试，不影响其他列。

### 6.2 拖拽/移动流转矩阵（一期前端规则；后端现状为「仅枚举校验，无状态机」）

| 从 \ 到 | in_progress | quoted | negotiating | on_hold | won | lost |
|---|---|---|---|---|---|---|
| `in_progress` | — | ✅ 直接 | ✅ 直接 | ✅ 弹窗填原因（可选） | ✅ 赢单弹窗（金额/成交日期）→ `win` | ⚠️ 角色分叉（§6.3） |
| `quoted` | ✅ 二次确认（回退） | — | ✅ | ✅ | ✅ | ⚠️ 分叉 |
| `negotiating` | ✅ 确认 | ✅ | — | ✅ | ✅ | ⚠️ 分叉 |
| `on_hold` | ✅ 恢复（必填恢复说明可选） | ✅ | ✅ | — | ✅ | ⚠️ 分叉 |
| `won` | 🔒 仅 admin/店长「撤销成交」（确认弹窗，记录原因） | 🔒 | 🔒 | 🔒 | — | 🔒 不允许直接转流失 |
| `lost` | 🔒 仅 admin/店长「重新打开」（确认） | 🔒 | 🔒 | 🔒 | 🔒 | — |

- 所有「直接」移动：`PATCH /project/prospects/:id {status:'<目标>'}`；乐观更新，失败回滚卡片并展示后端 `error` 中文文案（映射表复用 `ProjectDetailView.vue` 的错误码字典风格，新增商机相关错误码文案）。
- 回退/终态操作必须二次确认；确认弹窗需说明业务影响（如「撤销成交不会自动作废已生成的客户与订单」）。
- 拖拽权限：无写权限的卡片 `draggable=false`，拖拽起点即禁止并 toast「您只能推进自己负责的商机」（最终以后端 403 `prospect_*_forbidden` 为准）。

### 6.3 赢单与流失（必须走专用业务语义，不能简单 PATCH）

#### 赢单 → `won`
- 统一调用 **`POST /project/prospects/:id/win`**，请求体建议 `{ won_amount: <number>, won_at?: 'YYYY-MM-DD', customer_id?: <可选已有客户> }`（以接口实际支持为准；未传金额时用 `expected_amount` 兜底并在弹窗中预填，允许修改）。
- 前端注意：非 admin 直接 `PATCH {status:'won'}` 后端返回 `prospect_win_required`；admin 的 PATCH 会在服务端内部走赢单逻辑，但看板统一用 `/win`，便于审计与客户补建。
- 成功后卡片飞入「已成交」列（成功动画 ≤1.2s，可关闭动效），toast「已成交，客户档案已关联/创建」；若返回新建客户信息，抽屉内展示客户编号。
- 重复赢单返回 `prospect_already_won`：卡片直接校正到 won 列并提示。

#### 流失 → `lost`
- 拖拽到流失列或点「流失」：弹出原因对话框（必填，`lost_reason` ≤255 字，提供常用原因下拉：价格过高/选择竞品/需求取消/联系不上/项目延期/其他 + 备注）。
- **店长/admin**：`PATCH /prospects/:id {status:'lost', lost_reason}`（或 `POST /:id/lose`，以后端 `requestProspectLoss` 对管理角色的实际行为为准，开发前用店长 token 实测一次并固化）。
- **店员**：调用 **`POST /project/prospects/:id/lose`**（或 PATCH lost，服务端对 `store_clerk` 自动转为 `prospect_loss_requests` pending 申请，不直接改状态）；成功后卡片回到原列并显示「流失审批中」徽标（依据 `pending_loss_request_id`），toast「流失申请已提交，待店长审批」。
- 店长审批通过后（审批中心或看板内待办入口，二期可在看板顶部加「待我审批」抽屉），卡片随刷新/轮询进入流失列；驳回则徽标消失，可再次发起。
- 重复 pending 申请返回 `prospect_loss_request_pending`：前端按钮置灰并提示「已有待审批的流失申请」。

### 6.4 暂缓
- `POST /project/prospects/:id/hold`，body `{ reason? }`；或 `PATCH {status:'on_hold', on_hold_reason}`（二选一，开发时按路由实现固化；现有路由 `POST /:id/hold` 使用 `setProspectStatus('on_hold')`）。
- 拖出暂缓列即恢复 `in_progress`（或拖到目标业务列）。

### 6.5 卡片点击与快捷操作
- 点击卡片主体：打开商机详情抽屉（复用现有组件；需确认现有抽屉是否已抽取为独立组件，若否则本期抽取 `ProspectDetailDrawer.vue` 供列表页、组织看板、新看板三处复用）。
- 抽屉内能力（均已存在，看板不重写）：资料编辑、问卷更新（`PATCH /:id/quiz` 重算等级）、跟进记录、赢单/流失/暂缓、负责人改派（仅店长/admin，`owner_user_id` 必须为本店 active 的 `store_manager/store_clerk`，否则 `invalid_lead_owner/store_forbidden`）、订单链接查看（`GET /:id/order-links`）、新建零售单/项目单（带 `prospect_id` 跳转预填）。
- 新建订单入口：
  - 零售：`/erp/sales/orders/new?prospect_id=PS0004`（或现有开单弹窗支持 query 预填）；
  - 项目：`/erp/projects/new?prospect_id=990906`（创建项目接口 `POST /project/opportunities`，注意该路径名是项目「机会/项目订单」创建，不是商机创建）。
- 同一商机允许多订单并存，看板与抽屉不得做「已绑定订单则禁止再建」的限制（实测 PS0004 同时绑定 SO20261225-0001 与 PJ202612-0019）。

### 6.6 筛选、搜索与 URL 状态
- 筛选变更后 300ms 防抖更新 `?status=&owner=&level=&store=&keyword=&from=&to=&minAmount=&maxAmount=&groupBy=`，支持刷新保留与链接分享。
- 关键字走现有 `keyword`（匹配编号/名称/电话，含手机号归一化）。
- 现有后端已支持：`status`、`owner_user_id`、`level_id`、`store_id`（仅 admin 生效）、`keyword`、分页与排序字段白名单（`id/prospect_no/name/phone/status/owner_user_name/store_name/expected_amount/quoted_amount/won_amount/level_name/level_score/created_at`）。
- **需后端新增查询参数**（见 §7.2）：`date_field=created_at|won_at|qualified_at` + `date_from/date_to`、`min_amount/max_amount`（按当前口径金额字段）、`has_order=yes|no|retail|project`、`include_lost` 已存在。

---

## 7. 接口与数据需求

### 7.1 直接复用（已上线，勿重复开发）
| 用途 | 接口 |
|---|---|
| 商机列表/分桶 | `GET /pv/api/erp/project/prospects` |
| 商机详情 | `GET /project/prospects/:id`（返回 `{prospect, lead, customer}`） |
| 编辑/状态 | `PATCH /project/prospects/:id` |
| 问卷重算等级 | `PATCH /project/prospects/:id/quiz` |
| 赢单 | `POST /project/prospects/:id/win` |
| 流失申请/直接流失 | `POST /project/prospects/:id/lose` |
| 暂缓 | `POST /project/prospects/:id/hold` |
| 关联订单 | `GET /project/prospects/:id/order-links`、`POST /project/prospect-order-links`、`DELETE /project/prospect-order-links/:id`（写仅店长） |
| 组织看板（旧） | `GET /org-chart/kanban`（`totals:{leads,prospects,orders,tickets}` + 人员聚合） |
| 审批待办 | 现有 `/approvals` 系列（流失审批） |

### 7.2 列表接口建议增强（向后兼容）
1. `GET /project/prospects` 增加：`date_field/date_from/date_to`、`min_expected/max_expected`、`has_order`、`group_by`（可选，仅影响聚合不影响明细）。
2. 列表 SQL 补客户名快照：`c.name AS customer_name`（现已 join customers，仅 select 缺字段）。
3. 增加订单聚合，避免前端 N+1：
   ```json
   "order_summary": {
     "retail": [{"id": 990815, "order_no": "SO20261225-0001", "status": "confirmed", "amount": 68.57}],
     "project": [{"id": 990502, "project_no": "PJ202612-0019", "status": "settled", "amount": 1204.20}],
     "more_count": 0
   }
   ```
4. 增加 `last_followup_at`（若跟进表存在）用于「N 天未跟进」预警；若暂无跟进实体，列入二期。

### 7.3 新增看板统计接口（一期必需）
`GET /pv/api/erp/project/prospects/kanban/stats?<与列表相同筛选>`
返回（口径必须与列表完全一致，含权限 scope）：
```json
{
  "columns": [
    {"status": "in_progress", "count": 12, "expected_amount": 48200.0, "weighted_amount": 36150.0},
    {"status": "quoted", "count": 5, "expected_amount": 21000.0, "weighted_amount": 21000.0},
    {"status": "negotiating", "count": 3, "expected_amount": 9800.0, "weighted_amount": 9800.0},
    {"status": "on_hold", "count": 2, "expected_amount": 4000.0, "weighted_amount": 0.0},
    {"status": "won", "count": 8, "won_amount": 52600.0},
    {"status": "lost", "count": 4, "lost_amount": 15000.0}
  ],
  "funnel": {"leads_total": 8, "leads_qualified": 2, "converted": 1, "conversion_rate": 0.125},
  "mine": {"in_progress": 3, "due_followup": 1},
  "currency": "USD"
}
```
- 加权金额：`expected_amount * level_score/100`（等级分来自问卷 5 维，A≥80/B≥60/C≥40/D<40）；无等级时权重按 0 或产品给定默认值（需确认，见 Q6）。
- 统计接口必须复用列表的 `prospectFilter` 与全部 where 条件，禁止另一套权限口径。

### 7.4 可选字段/表结构（需产品确认后再排期）
1. **预计成交日期 `expected_close_date`**：源码与表结构中均不存在，看板与销售预测强需求。建议迁移给 `prospects` 加 `expected_close_date DATE NULL`，新建/编辑表单与卡片快捷编辑同步；看板支持按时间区间筛选与「本月预计成交」分组。
2. 列内手动排序：新增 `kanban_sort INT DEFAULT 0`（或独立 `prospect_kanban_state(prospect_id, user_id, column_status, sort)` 支持个人排序）。一期建议不做，避免多人排序互相覆盖。
3. 卡片颜色/标签自定义：不做。

---

## 8. 状态反馈、异常与文案

- 拖拽采用乐观更新 + 失败回滚；所有写操作期间卡片显示轻量 loading（禁重复提交）。
- 后端错误码 → 中文 toast 映射（至少覆盖）：
  - `prospect_win_required`：请使用「赢单」操作完成成交（不允许直接改状态）。
  - `prospect_already_won`：该商机已是成交状态。
  - `prospect_loss_request_pending`：已有待店长审批的流失申请，请勿重复提交。
  - `prospect_owner_change_forbidden` / `prospect_owner_required` / `lead_owner_change_forbidden`：无权变更负责人或负责人不能为空。
  - `store_forbidden` / `*_forbidden` / 403：无权操作其他门店/他人商机（以后端 message 为准，前端给通用无权限提示）。
  - `lead_info_incomplete`（转商机场景）：线索资料不完整，缺失项：`missing[]`；引导回收编辑线索。
  - `prospect_quiz_required`：转商机前必须完成需求问卷。
- 网络超时：保留原列位置，toast「操作未确认，请刷新后核对状态」，并提供「立即刷新」。
- 权限态：无 `page:prospects` 权限的角色访问路由显示 403 页（现有路由守卫统一处理）；看板内按钮按 `/auth/me` 权限与商机 owner 双重判断显隐，但**最终以后端裁决为准**。
- 空态：
  - 全量无数据：插画 +「还没有商机，从线索转化或新建商机开始」+ 主按钮；
  - 筛选无结果：「没有符合条件的商机」+ `清空筛选`；
  - 单列空：见 §4.3。

---

## 9. 非功能需求

1. **响应式**：断点 ≥1280 显示 6 列；1024–1280 显示 4 列 + 列横向滚动；<768px 按 §5.3 移动方案。触控拖拽（HTML5 DnD 在移动端不可用）使用长按拖拽或 ActionSheet，一期可只做 ActionSheet 推进。
2. **性能**：首屏看板数据 ≤2s（200 张卡片规模）；卡片订单摘要批量接口 P95 ≤500ms；拖拽动画 60fps；滚动使用虚拟列表或卡片分页（单列 >50 张时建议虚拟滚动）。
3. **刷新策略**：写操作成功后局部更新卡片 + 静默刷新统计；页面重新获得焦点时静默刷新；可选 60s 轮询（仅看板页可见时）；不做 WebSocket 强依赖。
4. **可访问性**：列/卡片具备 aria 标签；拖拽提供键盘等价操作（卡片菜单移动到列）；颜色不作为唯一状态表达，必须带文字标签。
5. **国际化**：全部文案走现有 i18n（`$t()`，中/英/高棉语至少不破坏 key 结构）。
6. **审计**：状态流转、赢单、流失审批、改派均由后端 `record()` 写审计；看板不直接写审计表。
7. **兼容**：不破坏现有 `/sales/activity`、`/erp/prospects`、审批中心与商机抽屉；新接口全部向后兼容（新增可选参数/字段）。

---

## 10. 验收标准与测试用例（可直接执行）

### 10.1 功能用例（基于本次 E2E 数据）
| 编号 | 角色 | 前置/数据 | 操作 | 预期 |
|---|---|---|---|---|
| SC-01 | admin | PS0004 进行中 | 打开 `/sales/kanban` | 「进行中」列出现 PS0004 卡片，显示 A·100、预计 $12,000、负责人 E2E测试销售、订单徽标 2（SO20261225-0001/PJ…） |
| SC-02 | 销售 test.sales | 本人 PS0004 | 拖到「谈判中」 | `PATCH` 200，卡片移动，刷新后保持 |
| SC-03 | 销售 test.sales | 任意可见商机 | 拖到「已流失」并填原因 | 不直接流失；卡片显示「流失审批中」；店长 test.manager 审批中心出现 `prospect_loss` 待办；通过后卡片进入流失列 |
| SC-04 | 店长 test.manager | 本店商机 | 拖流失 + 填原因 | 直接 `lost`（或按实测的 lose 接口行为），`lost_at/lost_reason` 落库 |
| SC-05 | 销售 test.sales | PS0004 | 拖「已成交」并填金额 12000 | 必须调 `/win`；成功后在 won 列；客户 CUS0042 关联，重复操作提示 `prospect_already_won` |
| SC-06 | 店长 | 暂缓列卡片 | 拖回进行中 | 状态恢复，`on_hold_reason` 保留为历史（不强制清空） |
| SC-07 | 销售 test.sales | 他人商机（如 PS0002 owner=13，若线上 scope 可见） | 尝试拖拽/编辑 | 前端按 owner 禁用；若前端未禁用，后端返回 403 且卡片回滚（**用来验证 §3.2 口径**） |
| SC-08 | admin | 多门店 | 门店筛选切店 | 列表与统计同步仅该店；非 admin 不出现门店筛选或仅本店 |
| SC-09 | 任意 | 关键字 `PS0004` / `E2E` / 客户电话 | 搜索 | 命中编号/名称/电话（含手机号归一化） |
| SC-10 | 任意 | 筛选无结果 | — | 空结果态 + 清空筛选可用 |
| SC-11 | 移动端 | 375px 宽 | 浏览/推进 | 横向列或锚点；ActionSheet 可完成 SC-02 等价流转；无横向页面溢出 |
| SC-12 | 工程师 test.electric | 登录 | 访问 `/sales/kanban` 与菜单 | 无商机菜单；直接访问 URL 被路由权限拦截（与现网菜单 5 个 page 权限一致） |

### 10.2 数据/口径验收
- 看板各列 count 之和（含/不含流失开关两种口径）与 `GET /prospects` 同筛选 total 一致。
- 统计接口金额与列表当前页/全量口径明确（建议统计走全量 where，不受分页影响）。
- 权限：test.sales/test.manager 所见数据范围与后端列表接口完全一致；若产品裁决为「店员仅本人」，需要后端修正线上 scope 并发版，看板无需改动。

### 10.3 回归
- `/sales/activity` 组织看板打开正常，组织树、人员抽屉内认领/问卷/赢单/零售确认等旧动作不受影响。
- `/erp/prospects` 列表筛选、问卷、编辑、分页正常。
- 审批中心流失审批通过/驳回链路正常。

---

## 11. 已知问题与待确认清单（开发前必须闭环）

1. **【高】店员数据范围不一致**：本地 HEAD 为仅本人，线上实测 test.sales 可见全店 8 线索/3 商机（owner=13/15）。需确认线上部署 commit 与产品口径（本人/全店/本店+公海），看板与列表、组织看板、导出统一。
2. **【高】是否收紧商机状态机**：后端当前对 `prospects.status` 仅做枚举校验，任意合法状态可互相 PATCH（含 won/lost 直改，赢单有 `prospect_win_required` 特例）。本 PRD §6.2 定义了前端软规则；需确认是否在后端增加合法迁移矩阵 + 审计（建议二期加，一期前端守卫 + 错误回滚）。
3. **【中】缺少预计成交日期字段**：销售预测/看板「本月预计成交」强依赖，需加字段与表单（§7.4）。
4. **【中】菜单名实不符**：「Kanban」菜单指向组织树页 `/sales/activity`。需确认新看板路由与菜单命名（建议「销售商机看板」+ 旧菜单改名「组织/人员看板」）。
5. **【中】线索状态语义重叠**：`new/unassigned/assigned` 与 `claim_stage(manager/clerk/claimed)` 组合口径需明确，漏斗统计与后续线索看板才能落地。
6. **【低】加权金额默认权重**：无等级/未做问卷商机在统计中的权重（建议 0 或默认 50%，需销售管理确认）。
7. **【低】同一商机多订单**：实测允许同时绑定零售单与多个项目单（非互斥），订单卡片聚合与提成归属（`prospect_order_links`）展示需与财务/销售确认口径。
8. **【发布】线上版本核对**：本文档源码结论基于本地 HEAD `d620023`，线上实际部署版本未知；开发前需核对线上 commit/数据库迁移版本（尤其迁移 097/098/114/116 是否在线上生效）。

---

## 12. 里程碑建议

- **M1（看板 MVP）**：新路由 + 6 列只读看板 + 现有筛选 + 卡片字段 + 详情抽屉复用 + 赢单/流失/暂缓/编辑动作 + 流失审批徽标 + 基础统计接口。
- **M2（体验与聚合）**：订单摘要聚合、客户名补字段、泳道分组、URL 视图状态、移动端 ActionSheet、超时/未跟进预警、统计漏斗。
- **M3（预测与个性化）**：预计成交日期字段、金额/时间筛选、个人列排序、常用视图、看板内审批快捷处理。

---

## 附录 A：项目订单端到端状态流转与限制（2026-12-25 实测，供卡片订单状态/下钻/预警使用）

> 本附录是本次「线索→商机→项目订单→勘测→多角色报价审批→施工→验收」全链实测结论，可作为看板订单徽标状态映射、详情下钻与后续项目看板的事实基线。验证项目：PJ202612-0020/990503（接口全链）、PJ202612-0021/990504（UI 全链）、PJ202612-0022/990505（死锁复现）。

### A.1 项目主状态机（13 态，实测推进路径）
```
created 待勘测
  → surveying 勘测中（预约/到场）
  → surveyed 已勘测（勘测提交）
  → quoted 已报价（结构+电气+综合报价审批通过）
  → contracted 已签约（合同客户签 + 公司盖章）
  → material_issued 已领料（领料出库触发，本次未走领料，直接开工允许 contracted）
  → constructing 施工中（店长开工，需进度款到账+队长交底确认）
  → constructed 施工完成（队长报完工，进度 100%）
  → accepted 已验收待并网（验收 passed 且 grid_status≠connected）
  → grid_connected 已并网（验收 grid_status=connected，本次实测落此态）
  → settled 已结清（尾款付清 + 店长结清；自动生成质保与 3 条回访）
  → closed 已闭环（后续回访/工具归还等完结）
cancelled 已作废（店长/admin；店员仅本人 sales_user 可作废，否则 project_cancel_forbidden；DELETE 仅 admin）
```
实测 PJ202612-0020 实际路径：`created → surveyed → quoted → contracted → constructing → constructed → grid_connected → settled`（未经过 material_issued/accepted，符合代码：开工允许 contracted/material_issued；验收 passed + `grid_status=connected` 直接落 grid_connected）。

### A.2 六阶段面板与开启规则
- 六阶段：①信息收集（销售）②现场勘测（结构/电气）③报价与签约 ④施工交付 ⑤验收结清 ⑥售后服务。
- 阶段**不自动推进**：当前阶段 blockers 清空后，由店长/admin 调 `POST /project/projects/:id/stages/:stage/open` 手动开启下一阶段；上一阶段未完成返回 `409 previous_stage_incomplete`（带 `blockers[]`）；阶段未开执行关键动作返回 `409 stage_locked`（前端有中文映射，实测验收未开阶段提交被拦）。
- 老数据兼容：项目主状态已落在该阶段对应 status 集合时，视为阶段默认开启（legacy defaultOpen），这也是 PJ202612-0019 能在 quoted 状态继续报价/合同的原因。
- 当前硬阻塞（stages.js）：需求确认单/初筛/客户锁定；勘测预约客户确认 + 勘测提交 +（若有方案行）方案确认 + **施工排期确认**；报价审批通过 + 合同 signed + 定金 paid；施工记录存在且状态≥constructed；验收通过 + 全款付清且 status=settled。安全交底、出厂测试、调试、变更单、培训、工具归还、回访已弱化为提醒，**不再硬阻塞**。

### A.3 关键动作 × 角色 × 前置（实测/源码）
| 动作 | 接口 | 允许角色 | 关键前置/错误码 |
|---|---|---|---|
| 需求单/初筛/锁定 | `POST /projects/:id/requirement-sheet`、`/prescreen`、`/confirm` | storeTeam（销售/店长） | 三项完成清阶段①阻塞 |
| 勘测预约/客户确认/到场 | `/survey-appointment`、`/survey-appointment/confirm`、`/survey-appointment/arrive` | surveyTeam=店长/店员/电气/结构 | arrive 需预约存在 |
| 保存/提交勘测 | `PUT /survey`、`POST /survey/submit` | surveyTeam；提交限被指派工程师或 admin | 须有 survey（`survey_required`）；提交后项目 surveyed 并生成方案推荐；现场照片非强制（0 张可提交） |
| 结构/电气报价 | `GET/PUT /structural-quote`、`/submit`、`/approve|/reject`；电气 `/electrical-quote*` 同构 | 写：店长/店员/对应工程师；**审批仅店长** | 仅 pending 可审批（`quote_not_pending`）；人天行×单价 + 材料行；通过后并入综合报价 |
| 综合报价 | `POST /quotes`、`POST /quotes/:id/approve` | storeTeam；审批店长（审批中心 bizType=quote） | 报价单 draft/pending/approved/rejected，新版提交后旧版 rejected（实测 v1 QT…0008 被 v2 QT…0009 取代） |
| 施工准备 | `PUT /construction/preparation` | admin 或被指派结构/电气工程师（`assertAssignedRole`） | 后端允许 status ∈ surveyed/quoted/contracted/material_issued |
| 排期确认 | `POST /construction/schedule/confirm` | **被指派施工队长本人**（captain_user_id 匹配） | preparation 必须有 `estimated_days`，否则 `construction_estimated_days_required`；允许 surveyed 等状态 |
| 队长技术交底确认 | `POST /construction/preparation/confirm` | 队长本人 | 仅 contracted/material_issued；preparation.status 须为 ready（实测 quoted 下返回 `invalid_project_status` details.allowed=[contracted,material_issued]） |
| 指派队长 | `POST /construction/assign` | 店长/admin | 项目状态 surveyed/quoted/contracted/material_issued；队长为 users.role=construction_captain |
| 合同创建/客户签/盖章 | `POST /contract`、`/contract/customer-confirm`、`/contract/stamp` | **店长**（admin 恒放行） | 创建前校验方案确认 + **排期已确认**（`construction_schedule_confirmation_required`，实测首单即被此 409 拦截）；客户签强制 `customer_signature_file_id`（`customer_signature_required`）；盖章强制 `company_stamp_file_id`（`company_stamp_required`）；盖章后合同 signed 并自动生成三期收款计划 |
| 收款计划确认 | `POST /payment-plans/:planId/confirm` | 店长/admin | 必须实收足额：不传 `received_amount` 且无已确认收据/应收核销时 `409 payment_not_received`（details 带 amount/received_amount）；可直接在 body 带 `received_amount` 确认 |
| 财务收据确认 | 财务模块收据「确认收款」 | 财务/店长 | **陷阱见 P3：应收全部付清会自动结清项目** |
| 开工 | `POST /construction` | 店长/admin | 阶段 construction 已开；status=contracted/material_issued；seq=2 进度款 paid（`progress_payment_plan_required`/`progress_payment_required`）；preparation.status=confirmed 且 `captain_confirmed_by=project.captain_user_id`（`construction_preparation_confirmation_required`）；construction 行存在 |
| 施工日志/完工 | `POST /construction/logs`、`/construction/complete` | **队长本人**（队长角色且 captain_user_id 匹配，否则 `captain_forbidden`；admin 放行） | 日志仅 constructing；完工 → constructions.completed/progress=100、项目 constructed |
| 验收 | `POST /acceptance` | 店长/admin | 阶段 acceptance 已开（否则 stage_locked）；status 须 constructed/accepted；result=passed 时 checklist 必须全部 passed（`acceptance_checklist_not_passed`，实测探针 400）；可带客户验收签字 file；grid_status=connected → grid_connected，否则 accepted |
| 结清 | `POST /settle` | 店长/admin | 必须有 passed 验收（`acceptance_required_for_settlement`）；全款到账；成功 → settled，自动生成 5 年质保 `warranties(WT…)` 与 week1/month1/month6 三条 `project_followups` |

### A.4 本次实测发现的流程问题（建议同步给实施/产品，看板可做预警）
- **P1【高·前后端门禁不一致】签约前施工准备 UI 死锁（3 单中复现）**：在 surveyed/quoted 阶段，「工程执行→施工准备与交底」表单对工程师/管理员的工期、交底、里程碑输入框与保存按钮被前端按 `contracted/material_issued` 禁用，队长侧也无排期入口；但合同创建又硬要求 `schedule_confirmed_at`，而后端 `PUT /construction/preparation` 在 surveyed/quoted 已对 admin/工程师放开、`/schedule/confirm` 也允许 surveyed。**纯 UI 路径在「勘测后、签约前」卡死**，本次通过真实接口（admin 写 preparation.estimated_days → 队长 token 确认排期）逃生。建议前端把「工期录入 + 队长排期确认」在 surveyed/quoted 阶段开放（与后端对齐），否则实施交付必须依赖管理员接口/后台改数。
- **P2【中·状态回弹】勘测到场后预约状态被阶段判定视为未确认**：结构/电气双工程师 `/arrive` 后 appointment.status=`arrived`，阶段 blockers 计算只认 `confirmed`，导致 `survey_appointment_not_confirmed` 重新出现；3 个项目均需再调一次 `/survey-appointment/confirm` 才能清除。建议统一 arrived 与 confirmed 的 blocker 判定或到场自动确认。
- **P3【高·资金动作可跳过交付】财务「确认收款」自动结清**：`apps/backend/src/finance/service.js` L211-219，收据确认后若该项目 `receivables` 无 pending/partial，立即调用 `projectService.markSettled`（不校验施工/验收），项目直接 settled 并生成质保/回访。PJ202612-0019 因此在未施工未验收时被提前结清。建议自动结清前增加「验收 passed（或 explicitly 允许免验收）」门禁，或将自动动作降级为「全款收讫，待结清」。看板对 `settled` 但无验收单/无完工记录的项目应打「异常结清」风险标。
- **P4【中·操作语义】收款计划「确认到账」按钮在未先收款核销时必报 `payment_not_received`**：UI 未引导必须先做「收款核销 → 销售经理确认收款（收据）」两步，或在确认弹窗支持直接填写实收金额（后端已支持 `received_amount`）。建议产品统一收款交互，避免店长误判为系统故障。
- **P5【低】无 active 套餐/方案时 `/solution/confirm` 返回 `solution_recommendation_required`**：但无方案行时 `solution_not_confirmed` blocker 不出现，流程可继续；方案确认的必填性与套餐主数据依赖需在实施前明确。
- **P6【数据可见性】线上店员数据范围与本地源码不一致**：见正文 §3.2 与待确认 Q1，影响商机/线索/项目看板的权限口径，需优先核对线上部署版本。
