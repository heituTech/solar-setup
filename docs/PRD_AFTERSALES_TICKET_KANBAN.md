# 售后工单看板 产品需求文档（开发版）

- 文档版本：v1.0（2026-12-25，基于 www.heitu.tech/erp 实测 + 本地仓库 HEAD `d620023` 源码核对）
- 适用模块：运营管理 → 售后服务 → **售后工单**（新切片 `aftersales_tickets`，后端目录 `apps/backend/src/aftersales/`，接口前缀 `/pv/api/erp/aftersales`）
- 关联但独立的旧模块：同页 Tab「服务请求 / 服务工单 / 质保索赔」（旧 `service_requests / service_orders` 体系，含项目售后），**本期不与新工单混用**（见 §11 Q1）。
- 本次实测数据（E2E，可清理）：
  - 工单 **`TK20261225000003`**（数字 id=4，绑定零售订单 `SO20261225-0001`/sales_order_id=990815，门店 SolarHub Kampot id=3，客户 E2E测试客户01，优先级 normal）
  - 工单任务 id=4「E2E远程指导重启逆变器并复核电压」（后端 PATCH 指派给 test.electric uid71 成功）
  - 流转实测：`open → in_progress → resolved → closed`，并经 API 验证 `closed → open` 可直接重开。

---

## 1. 背景与目标

### 1.1 现状
- 售后服务页 `/erp/aftersales` 共 4 个 Tab：**售后工单（新）**、服务请求（默认选中，旧）、服务工单（旧）、质保索赔（旧）。
- 新售后工单面板 `TicketsPanel.vue` 目前是**分页表格 + 新建弹窗 + SLA 设置弹窗 + 详情抽屉 `TicketDrawer.vue`**，无看板、无拖拽、无统计卡片。
- 后端工单模型、任务、SLA 规则、可见性、通知已较完整，但列表筛选与统计能力弱（无负责人/分类/SLA 超时/时间区间筛选，无 stats 接口）。
- 工单仅能直连**零售订单** `sales_orders`（建单订单搜索 `GET /tickets/order-search` 只搜零售单），**没有 `project_id`**；项目售后仍在旧模块。

### 1.2 目标
1. 在售后工单 Tab 内新增**看板视图**（列表/看板切换，不新增一级菜单也可落地），按工单 4 状态分列，支持拖拽流转、SLA 预警、任务进度与负责人识别。
2. 补齐看板必需的后端能力：看板聚合/统计接口、负责人/分类/超时/时间区间筛选、（建议）服务端状态迁移规则与审计。
3. 修复本次实测发现的前端缺陷（新建任务负责人不保存、已关闭工单无重开入口等，见 §10）。
4. PC 与移动端可用；复用现有新建工单弹窗、详情抽屉、任务组件、SLA 设置与消息通知。

### 1.3 非目标（本期不做）
- 不重做旧「服务请求/服务工单/质保索赔」模块，不做新旧数据迁移（除非产品另立项目，见 Q1）。
- 不做工单排班、备件库存联动、客户评价/回访自动化（可入后续迭代）。
- 不做复杂 SLA 日历（节假日/工作时间）；现有 SLA 为自然分钟口径。
- 不强制把项目售后并入本模块（需先决策 `project_id` 建模，见 Q2）。

---

## 2. 状态、优先级与 SLA 映射（开发直接使用）

### 2.1 工单状态 `aftersales_tickets.status`（仅 4 值）

| 原值 | 中文 | 看板列 | 进入时后端行为 | 现有前端入口 |
|---|---|---|---|---|
| `open` | 待处理 | 待处理 | 建单默认；写 `store_id`、默认负责人、按优先级算 SLA 截止 | 新建工单 |
| `in_progress` | 处理中 | 处理中 | **首次写入时自动写 `first_responded_at`**（源码 ticket-service 约 L421） | 抽屉「开始处理」 |
| `resolved` | 已解决 | 已解决 | 写 `resolved_at` | 抽屉「标记解决」（Popconfirm 二次确认） |
| `closed` | 已关闭 | 已关闭 | 写 `closed_at`；若未解决先补 `resolved_at` | 抽屉「关闭工单」（Popconfirm） |

- **后端当前无状态机矩阵**，仅做枚举校验 `invalid_ticket_status`：任意状态可 PATCH 成任意合法值（实测 admin 直接 `closed → open` 返回 200）。
- 前端按钮序列（`TicketDrawer.vue` 约 L299-312）：open→`开始处理`；in_progress→`标记解决`+`重新打开`；resolved→`关闭工单`+`重新打开`；**closed 后抽屉只剩「新建任务」，没有重开按钮（与关闭提示文案「可重新打开」不符，属缺陷/缺口，见 §10-D2）**。

### 2.2 优先级 `priority`（4 值，含 SLA）

| 原值 | 中文 | 响应时限（分钟） | 解决时限（分钟） | 展示建议 |
|---|---|---|---|---|
| `urgent` | 紧急 | 30 | 1440（24h） | 红色 + 脉冲点 |
| `high` | 高 | 120（2h） | 2880（48h） | 橙红 |
| `normal` | 普通（默认） | 240（4h） | 4320（72h） | 蓝 |
| `low` | 低 | 480（8h） | 7200（120h） | 灰 |

- SLA 规则表（迁移 116）`aftersales_sla_rules`，建单按 priority 取启用规则计算 `response_due_at / resolve_due_at`；**优先级变更且工单未结案时重新计算两个截止时间**（源码约 L460-474）。
- 实测 normal 工单：创建 `2026-12-25 08:55:17` → 响应截止 `2026-12-25 12:55:17`、解决截止 `2026-12-28 08:55:17`，与规则完全一致。
- 接口：`GET /aftersales/tickets/sla-rules`（登录可读）、`PUT /aftersales/tickets/sla-rules/:id`（**仅 admin**；现网 UI 对非 admin 应只读/隐藏保存，需实测按钮态）。
- 现网前端只用 `resolve_due_at` 做超时红标（`TicketDrawer.vue` 约 L68-70），**没有响应 SLA 倒计时/超时筛选/统计**——看板需补齐。

### 2.3 分类 `category`
- 后端**不约束枚举**（自由字符串）；前端固定选项：`repair 维修 / maintenance 保养 / install 安装 / consult 咨询 / complaint 投诉 / other 其他`。
- 看板卡片与筛选按这 6 类做中文映射；历史/外部写入的未知值原样显示原值并归入「其他」筛选兜底。

### 2.4 工单任务 `aftersales_ticket_tasks`
- 状态：`todo 待办 / doing 进行中 / done 已完成 / cancelled 已取消`。
- 字段：`title, description, assignee_user_id, due_at, status, completed_at`；可指派任意 active 用户；指派/变更指派人会发消息通知（`aftersales_ticket_task`）。
- 工单列表/详情带 `task_count`、`open_task_count`（实测 PATCH 响应对象含这两个字段；列表序列化以联调为准，缺失则后端补）。

---

## 3. 角色、可见性与操作权限

### 3.1 数据可见性（源码 `visibilityClause` 约 L40-60，已用账号抽验）
- `admin`：全部工单。
- `store_manager / store_clerk`：限同 `store_id`（工单 `store_id` 必填；无门店的工单对门店角色不可见）。实测 test.sales(uid68)、test.manager(uid69) 均能看到门店 3 的 `TK20261225000003`。
- 其他角色（工程师/队长/财务等）：`user_stores` 授权门店 **OR** 本人是 `owner_user_id / creator_user_id / 任务 assignee`。
  - 实测 test.electric(uid71) 最初看不到工单，任务指派给其本人后 `GET /tickets` 即可见 1 条（任务指派人可见，验证通过）。
  - test.crew(uid72) 无任务关联、无门店授权时工单列表 total=0。
- 越权访问详情/操作返回 `ticket_forbidden`(403)。

### 3.2 字段级写权限（源码约 L75-86 / L384-393）
| 操作 | admin | 店长（同店） | 工单负责人 owner | 创建人 creator | 其他 |
|---|---|---|---|---|---|
| 状态 `status`、优先级 `priority`、改派 `owner_user_id` | ✅ | ✅ | ✅（owner 快照） | ❌（除非兼 owner/店长） | ❌ |
| 标题/描述/分类 | ✅ | ✅ | ✅ | ✅ | ❌ |
| 新建工单 | ✅ | ✅ | 所有登录角色均可（建后通知默认负责人） | — | — |
| 任务增改/勾选 | 能看到工单的用户（现有路由仅 `app.auth`，服务端做工单可见性校验；任务级角色限制以实测/源码为准） |

> 看板拖拽改状态属于 `status` 写：前端必须按「admin / 同店店长 / 本人是 owner」三条件控制可拖；创建人但非 owner 的卡片不可拖状态，只能打开抽屉编辑内容。最终以后端 403 为准并回滚。

### 3.3 默认负责人规则（已由源码 + 实测确认）
- 权威实现 `ticket-service.js` 的 `findStoreManager`（L276-284）：
  ```sql
  SELECT id, name FROM users
  WHERE role='store_manager' AND status='active' AND store_id=?
  ORDER BY id LIMIT 1
  ```
  即**取本门店 user id 最小（最早创建）的在职店长**；查不到时 `owner_user_id/owner_name` 写 `null`（通知层另有 admin 兜底，以通知代码为准）。
- 实测门店 3 新建工单默认 `owner_user_id=14 / Zhang Mincan`（uid14 早于本次新建的 test.manager uid69，二者同为 store_manager + store_id=3），与代码完全吻合，并非取自 `stores.manager_user_id`。
- 待产品确认点：多店长门店固定派给「最早店长」是否合理（Q3：是否改为主数据指定负责人/轮值/负载均衡）。看板「负责人筛选/改派」直接读写 `owner_user_id` 即可；测试工单已用 admin PATCH 改派到 uid69，避免停留在真实店长待办中。

---

## 4. 页面结构与信息架构

### 4.1 入口与路由（建议两档方案，产品择一）
- **方案 A（推荐，改动小）**：保留 `/erp/aftersales`，在「售后工单」Tab 内、表格上方增加视图切换 `表格 | 看板`，状态同步到 URL（`?tab=tickets&view=kanban`），刷新可保留。
- **方案 B（独立看板）**：新增路由 `/aftersales/kanban` 与菜单「售后服务 → 工单看板」，与列表并存；适合后续看板承载更多拖拽/统计定制。
- 不建议替换掉表格：客服批量检索、录单仍以表格高效；看板用于调度与推进。

### 4.2 看板布局
1. **页头**：标题「售后工单看板」；视图切换；主按钮 `+ 新建工单`（复用现有弹窗：绑定订单/直接选门店两种方式）；右侧 `SLA 设置`（仅 admin 可保存）、`刷新`、密度。
2. **统计条（新增，§7.3）**：待处理数、处理中数、已解决（今日）、已关闭（今日）、**已超时数（红色）**、**响应超时数（橙色）**、我负责的未结案数；点击数字等价于追加对应筛选。
3. **筛选栏**：
   - 现有：关键字（工单号/标题/客户名/订单号）、门店、状态、优先级；
   - 新增：负责人（下拉，支持「我负责的」快捷项）、分类、任务指派人（可选）、SLA 状态（正常/临期/已超时-解决/已超时-响应）、创建时间区间、是否绑定订单、订单号精确搜索。
   - 筛选条件同步 URL query。
4. **泳道（二期可选）**：按负责人 / 优先级 / 门店（admin）分组；一期默认不分组，优先级用卡片色条表达。
5. **四列看板**：`待处理 open`、`处理中 in_progress`、`已解决 resolved`、`已关闭 closed`（closed 默认展示但默认折叠/虚拟滚动，避免历史过长；提供「显示已关闭」开关，默认显示最近 50 张或近 7 天）。
6. **卡片详情**：点击卡片打开现有 `TicketDrawer.vue`（本期需修复其中缺陷并补响应 SLA 展示、关闭后重开按钮）。

### 4.3 列定义

| 列 | 状态 | 列头附加 | 列内排序建议 |
|---|---|---|---|
| 待处理 | `open` | 数量；其中响应超时数（若有，红点+数字） | 优先级权重（urgent>high>normal>low）→ 响应截止升序 → 创建时间升序 |
| 处理中 | `in_progress` | 数量；解决超时数 | 解决截止升序（超时最久在前）→ 优先级 |
| 已解决 | `resolved` | 今日解决数 | 解决时间倒序 |
| 已关闭 | `closed` | 近 7 天关闭数（折叠） | 关闭时间倒序 |

> 一期不做卡片手动排序持久化（表无排序字段）；列内顺序由后端排序参数或前端按 SLA 截止/优先级计算。

---

## 5. 工单卡片设计

### 5.1 卡片内容（PC）
1. 第一行：工单编号 `TK20261225000003`（等宽弱化）+ 优先级色条/徽章（紧急/高/普通/低）+ 分类图标+中文（维修/保养/安装/咨询/投诉/其他）。
2. 第二行（标题，最多 2 行）：`title`；投诉/紧急单标题加粗。
3. 第三行（客户与来源）：客户姓名 + 电话（点击拨号 `tel:`）；来源订单徽标 `SO20261225-0001`（点击新窗打开零售订单详情）；无订单时显示门店名徽标（`直接门店单`）。
4. 第四行（SLA 区，核心）：
   - 响应：`响应 12:55` + 倒计时/耗时；超过 `response_due_at` 显示红色 `响应超时`；
   - 解决：`剩余 2天3小时` / `已超时 1小时20分`（依据 `resolve_due_at`，红色；临期 ≤2h 橙色）；
   - 已结案卡片显示实际耗时（`resolved_at - created_at`、`closed_at - created_at`），不再显示倒计时。
5. 第五行（任务与负责人）：任务进度 `任务 1/2`（done/total；无任务不显示）+ 逾期任务红点；负责人头像/姓名（`owner_name`，无负责人显示 `未分配`）；创建人（弱化，hover 显示 `创建人 Doubao`）。
6. 底部 hover 快捷操作（按权限）：`开始/推进`（按当前状态给唯一主动作）、`重开`（resolved/closed）、`改派`、`新建任务`、`详情`。
7. 左侧 3–4px 色条表示优先级；超时卡片整体浅红描边/底色（克制，避免大面积红色）。

### 5.2 数据来源
- 列表 `GET /aftersales/tickets`（现支持 `store_id/status/priority/keyword/page/page_size`，固定 `ORDER BY id DESC`，源码约 L196-243）。
- 详情 `GET /aftersales/tickets/:id` 返回 `{ticket, tasks, sla, store_name}`。
- 列表行已含/应含：`ticket_no,title,category,priority,status,store_id,store_name,sales_order_id,order_no,customer_name,customer_phone,owner_user_id,owner_name,creator_user_id,creator_name,response_due_at,resolve_due_at,first_responded_at,resolved_at,closed_at,task_count,open_task_count,created_at`（以实际序列化为准，缺字段由后端在列表 SQL 补齐，全部为表内字段或可聚合字段）。

### 5.3 移动端
- 单列卡片流 + 顶部 4 列锚点 chips（带数量与超时红点）；或横向滑动列（列宽 84vw）。
- 不使用拖拽（HTML5 DnD 不支持触摸）：卡片主按钮按状态推进（开始处理/标记解决/关闭工单/重新打开），次要操作进 ActionSheet（改派/任务/详情/拨号）。
- SLA 倒计时与电话按钮必须在首屏可见。

---

## 6. 交互与流转规则

### 6.1 拖拽流转（一期前端规则；服务端规则见 §7.4）

| 从 \ 到 | open | in_progress | resolved | closed |
|---|---|---|---|---|
| `open` | — | ✅ 直接（自动写首次响应时间） | ⚠️ 允许但建议二次确认（跳过处理中）；后端不拦截 | ⚠️ 需确认（未解决直接关闭，后端会补 resolved_at） |
| `in_progress` | ✅ 重新打开（确认） | — | ✅ Popconfirm 确认（可填解决备注，若后端支持） | ✅ 确认关闭 |
| `resolved` | ✅ 重新打开 | ✅ 退回处理中 | — | ✅ 关闭 |
| `closed` | ✅ **必须提供重开入口（当前 UI 缺失）**，确认后 PATCH `open` | ❌ 不允许直接跳到处理中（先重开） | ❌ | — |

- 拖拽调用 `PATCH /aftersales/tickets/:id`，body 仅 `{status:'<目标>'}`；乐观更新，失败回滚并 toast 后端错误。
- 权限不足（非 admin/同店店长/owner）时卡片不可拖；若绕过前端，后端返回 `ticket_forbidden`，卡片回滚 + 提示。
- 所有结案类动作（resolved/closed）保留现有 Popconfirm 文案风格；建议关闭弹窗可填「处理结果/关闭原因」（**需后端确认是否已有字段；没有则一期不强制，记入 Q4**）。
- 拖拽到 `urgent/high` 等优先级变更不属于状态拖拽；优先级在抽屉或卡片快捷菜单修改（`PATCH {priority}`，未结案会重算 SLA，需二次提示「修改优先级将重算 SLA 时限」）。

### 6.2 点击卡片与抽屉
- 打开现有 `TicketDrawer.vue`，展示：状态/优先级/SLA 双时限、完整字段、来源订单、描述、任务列表（新增/勾选/指派/截止）、创建与流转时间。
- 抽屉需补：
  1. **closed 状态显示「重新打开」按钮**（有权限时），调用 `PATCH {status:'open'}`；
  2. 响应 SLA 状态（`response_due_at` 倒计时/超时），与解决 SLA 同样的红色/橙色表达；
  3. 负责人改派控件（admin/店长/owner），候选人为本门店 active 用户（复用现有用户/负责人接口；若现网无候选接口，用 `GET /project/master/options` 或用户精简列表，需确认权限）；
  4. 任务新建弹窗修复指派人保存缺陷（§10-D1）。

### 6.3 新建工单（复用现弹窗，记录验收要点）
- 绑定方式：`绑定订单`（远程搜索 `GET /tickets/order-search?keyword=`，仅零售订单，展示 `订单号 客户 电话`，选中后带出门店与 `订单状态：confirmed` 等）/ `直接选择门店`（必选门店，否则后端 `store_or_order_required` 400）。
- 必填：标题；绑定订单或门店二选一；客户姓名/电话可手填覆盖订单快照；分类默认维修；优先级默认普通；描述 ≤5000 字。
- 提交 `POST /aftersales/tickets`：所有登录角色可调；成功返回工单号并 toast（实测 `工单 TK20261225000003 已创建`），列表刷新；默认 owner 与通知按 §3.3。
- 异常：未选订单且未选门店 → `store_or_order_required`；订单搜索无结果给空态与「改为直接选择门店」。

### 6.4 任务交互
- 抽屉「新建任务」：标题必填、负责人（用户下拉）、截止时间（datetime）、描述；提交 `POST /aftersales/tickets/:id/tasks`。
- 任务行支持状态循环（todo→doing→done；勾选直接 done），调用 `PATCH /aftersales/ticket-tasks/:id {status}`；指派变更 `PATCH {assignee_user_id}`，后端发通知。
- 卡片任务进度取 `task_count/open_task_count`；全部完成时进度 `n/n` 且无逾期红点。

### 6.5 筛选/搜索/排序
- 关键字沿用后端 `keyword`（工单号/标题/客户名/订单号）。
- 新增筛选参数（§7.2）上线前，前端不得假筛选（不能只过滤当前页）；后端未支持的筛选项先不展示或明确标注「即将上线」。
- 看板列内排序优先使用后端 `sort` 参数（若扩展白名单），否则前端对已加载卡片排序并在「加载更多」时合并。
- 分页策略：看板每列独立分页（每列 20，列底「加载更多」）或首屏每列 50 + 筛选收敛；不要用现有全局 page=1 单页 10 条直接堆看板。

---

## 7. 接口与数据需求

### 7.1 已可直接复用
| 用途 | 接口 |
|---|---|
| 工单列表 | `GET /pv/api/erp/aftersales/tickets`（`store_id,status,priority,keyword,page,page_size`） |
| 工单详情 | `GET /aftersales/tickets/:id` → `{ticket,tasks,sla,store_name}` |
| 创建工单 | `POST /aftersales/tickets` |
| 更新状态/优先级/负责人/内容 | `PATCH /aftersales/tickets/:id` |
| 新建任务 | `POST /aftersales/tickets/:id/tasks` |
| 更新任务/指派 | `PATCH /aftersales/ticket-tasks/:taskId` |
| 零售订单搜索 | `GET /aftersales/tickets/order-search?keyword=` |
| SLA 规则读/改 | `GET /aftersales/tickets/sla-rules`、`PUT /aftersales/tickets/sla-rules/:id`（admin） |

### 7.2 列表接口增强（看板必需，向后兼容）
`GET /aftersales/tickets` 增加：
- `owner_user_id`（含 `mine=1` 快捷口径，按当前用户）；
- `category`（支持逗号多选）；
- `assignee_user_id`（按任务指派人，EXISTS 子查询）；
- `sla_breach=resolve|response|any`、`sla_warning=1`（临期阈值建议 ≤120 分钟，可配）；
- `date_from/date_to` + `date_field=created_at|resolved_at|closed_at`；
- `has_order=1|0`、`order_no`（精确）；
- `sort` 白名单扩展：`created_at,resolve_due_at,response_due_at,priority,status,updated_at`（当前固定 id DESC）；
- 列表行补 `task_count/open_task_count`（若尚未输出）与 `response_breached/resolve_breached` 布尔（也可前端按时间计算，但统计/筛选必须后端算）。

### 7.3 新增看板聚合/统计接口
建议：`GET /aftersales/tickets/kanban?<同筛选>` 一次返回四列卡片（每列限量 + total）与统计，减少前端四次请求；或保留列表接口、新增：
`GET /aftersales/tickets/stats?<筛选>`
```json
{
  "columns": [
    {"status": "open", "count": 6, "response_breached": 1, "resolve_breached": 0, "due_soon": 2},
    {"status": "in_progress", "count": 4, "response_breached": 0, "resolve_breached": 1, "due_soon": 1},
    {"status": "resolved", "count": 3, "resolved_today": 2},
    {"status": "closed", "count": 21, "closed_today": 1}
  ],
  "mine_open": 2,
  "sla": {
    "response_breached_total": 1,
    "resolve_breached_total": 1,
    "avg_first_response_minutes": 42,
    "avg_resolve_minutes": 1680
  }
}
```
- 统计口径（可见性 where、筛选、门店 scope）必须与列表完全一致；平均耗时基于 `first_responded_at/resolved_at/created_at` 计算，排除未响应/未解决单。
- 超时判定：未结案工单 `NOW() > response_due_at / resolve_due_at`；已结案按实际时间戳判定是否曾超时（可选 `response_breached_at` 固化，一期可实时算）。

### 7.4 建议补强的服务端规则（需产品确认后实施）
1. **状态迁移矩阵**：当前任意状态可互改。建议增加显式白名单（§6.1），对非法跳转返回 `invalid_ticket_transition`(409) 并在 details 给出 `allowed[]`（参考项目模块 `invalid_project_status` 的错误结构，前端可直接复用提示模式）。
2. **关闭/解决备注**：若需要处理结论，给 `aftersales_tickets` 增加 `resolution_note / closed_note`（或复用描述追加 + 审计）。
3. **重开审计**：`closed/resolved → open` 记录操作人、时间、原因（现有更新是否写审计需确认；建议补 ticket 审计记录）。
4. **SLA 规则变更影响**：改规则只影响新工单还是重算未结案工单，需明确（当前仅优先级变更重算）。

### 7.5 数据模型缺口（二期决策）
- **项目售后关联**：若看板要覆盖项目订单售后，需给 `aftersales_tickets` 增加 `project_id NULL` + `project_no` 快照与项目订单搜索（参考零售 `order-search` 实现），并定义与旧 `service_requests`（已支持关联项目）的边界/迁移（Q1/Q2）。
- 工单来源独立枚举（现无 `source` 字段，靠有无 `sales_order_id` 区分订单单/门店单）；若要区分电话/微信/到店/报修码，需加 `source`。

---

## 8. 通知与消息（复用，不新建通道）
- 建单后通知默认 owner（店长/admin 兜底）。
- 任务指派/变更通知指派人（已实现，实测任务 API 指派 uid71 后该工程师工单列表可见，通知到达以消息中心为准，建议联调验证）。
- 建议（二期）：SLA 临期/超时定时通知 owner 与店长（需后端定时任务；当前无超时扫描任务，属新增）。
- 工单状态流转是否通知客户/创建人：现网未见客户通知（无客户用户体系），一期不做。

---

## 9. 通用交互、异常与非功能需求

### 9.1 状态反馈
- 拖拽乐观更新 + 失败回滚；按钮动作期间 loading 防重复提交；Popconfirm 动作保留。
- 错误码中文映射至少包含：
  - `store_or_order_required`：请选择关联订单或直接选择门店。
  - `ticket_forbidden`：无权操作该工单（仅限负责人/店长/管理员）。
  - `invalid_ticket_status` / `invalid_ticket_transition`：当前状态不允许该流转（提示允许的目标状态）。
  - `invalid_ticket_priority` / SLA 规则相关错误。
  - 任务相关：`task_not_found`、指派人不存在/已停用等（以后端实际 error 为准）。
- 空态：
  - 整板无工单：插画 +「暂无售后工单」+ `新建工单`；
  - 某列空：`暂无待处理工单` 等；
  - 筛选无结果：`没有符合条件的工单` + `清空筛选`。
- 加载：列骨架屏；单列失败可独立重试；统计条失败不阻塞看板。

### 9.2 非功能
1. 响应式：≥1280 四列；768–1280 四列紧凑或横向滚动；<768 按 §5.3。
2. 性能：首屏四列各 20 张卡片 ≤2s；统计接口 P95 ≤500ms；SLA 倒计时在前端按 30s 粒度刷新，避免每秒重渲染。
3. 实时性：写操作后局部更新 + 静默刷新统计；页面可见时 60s 轮询或手动刷新；不强制 WebSocket。
4. 可访问性：卡片可 Tab 聚焦，提供键盘等价的状态移动菜单；颜色不作为唯一优先级/超时表达（带文字与图标）。
5. 国际化：沿用 `$t()`，不破坏现有中英文案。
6. 兼容：不影响旧四 Tab、SLA 设置、消息中心；新参数/字段全部向后兼容。

---

## 10. 本次 E2E 实测发现的缺陷/缺口（需求中一并修复）

- **D1【前端缺陷，建议本期修复】新建任务选择负责人后未保存。**
  - 复现：工单 `TK20261225000003` 抽屉 → 新建任务 → 选择「E2E测试电气（电气工程师）」→ 提交，提示「任务已创建」，但任务显示「负责人：-」；`GET /tickets/4` 中 task id=4 `assignee_user_id=null`。
  - 对照：`PATCH /aftersales/ticket-tasks/4 {"assignee_user_id":71,"status":"doing"}` 立即成功，详情正确显示「E2E测试电气」。
  - 判断：前端任务弹窗负责人字段绑定/提交字段名问题（后端与通知链路正常）。修复时补一条 UI 自动化/手工用例：新建带负责人任务后详情与列表 `assignee` 正确，且指派人收到通知。
- **D2【交互缺口】已关闭工单没有「重新打开」入口。** 后端支持 closed→open（实测 200），但 `TicketDrawer.vue` 在 closed 状态仅余「新建任务」。需在抽屉与看板卡片菜单补「重新打开」（受 status 写权限控制），并补确认弹窗与重开原因（可选）。
- **D3【数据口径/污染风险】默认负责人落到真实店长 uid14（Zhang Mincan）。** 新建测试工单会进入真实用户队列；需明确默认 owner 规则（§3.3/Q3），并在测试/演练环境提供门店负责人配置；E2E 数据已改派 uid69。
- **D4【能力缺口】响应 SLA 未被前端消费。** 后端已算 `response_due_at`/`first_responded_at`，前端仅展示解决超时；看板与抽屉需补响应倒计时、响应超时筛选与统计。
- **D5【能力缺口】列表无负责人/分类/超时/时间筛选与统计接口**，看板所需后端增强见 §7.2/§7.3。
- **D6【模型缺口】新工单无法关联项目订单**（无 `project_id`，订单搜索仅零售单），项目售后仍在旧「服务请求/服务工单」模块；需产品决策是否合并（Q1/Q2）。
- **D7【观察】工单编号规则与其他单据不同**：`nextCode('aftersales_ticket','TK',{period:dayPeriod(), separator:'', width:6})` 生成 `TK` + `YYYYMMDD`（8 位）+ 6 位日内序列，故为 `TK20261225000003`（同日第 3 单）；而零售/项目单据多为「前缀 + 月周期 + 4 位」并带分隔符（`SO20261225-0001`、`PJ202612-0019`）。若看板/报表要求统一编码风格，需单独立项确认（不建议在本期静默改规则）。

---

## 11. 待确认清单（开发前闭环）

1. **【高】新旧售后模块关系**：同页旧 Tab「服务请求/服务工单/质保索赔」是否仍在用？项目售后（含项目编号、并网/验收后维保）是否计划迁入新工单？决定看板是否需要 `project_id` 与项目单搜索。
2. **【高】项目售后建模**：若迁入，`aftersales_tickets` 增加 `project_id/project_no` 快照还是复用 `sales_order_id` 多态来源；订单搜索是否扩展为零售 + 项目联合搜索。
3. **【中】默认负责人策略是否合理**：现状已查明为「本门店最早创建（id 最小）的在职 store_manager」（`findStoreManager`），多店长门店无轮值/负载概念；需产品确认是否改为门店主数据指定负责人、按负载分配或店长池轮值。
4. **【中】结案是否必须填写处理结果**：是否新增 `resolution_note`、关闭原因枚举，以及是否对客户输出工单处理单/打印。
5. **【中】服务端是否本期上线状态迁移矩阵**（§7.4），还是先由看板前端守卫；建议至少补 closed 重开的审计。
6. **【中】SLA 超时通知与值班**：是否需要定时扫描 + 消息/邮件/短信升级；临期阈值（建议 120 分钟）是否按优先级差异化。
7. **【中】工单是否需要客户评价、回访、与质保索赔联动**（旧模块有质保索赔 Tab 与 `warranties` 质保数据，项目结清自动生成 5 年质保 WT 与回访计划）。
8. **【低】工单编号规则统一**（D7）。
9. **【发布】线上版本核对**：本文依据本地 HEAD `d620023` 与线上实测；上线前确认迁移 116（SLA）等已在线上生效，且线上 `aftersales` 路由版本与本地一致。

---

## 12. 验收标准与测试用例

### 12.1 看板与流转
| 编号 | 角色 | 操作 | 预期 |
|---|---|---|---|
| TK-01 | admin | 打开售后工单看板（视图切换） | 四列渲染；`TK20261225000003` 在「已关闭」列，卡片显示编号/标题/普通徽标/维修/客户/订单号/SLA 时间/负责人 E2E测试店长/任务 1/1 |
| TK-02 | admin | 将该卡片从已关闭拖到待处理（或菜单重开） | 确认后 PATCH 200，卡片进入 open，`closed_at` 保留历史但状态为 open；列表/统计同步 |
| TK-03 | admin | open→处理中 | `first_responded_at` 被写入（若此前为空），响应 SLA 停止超时计时 |
| TK-04 | 店长 test.manager | in_progress→已解决→已关闭 | 两次确认；`resolved_at/closed_at` 写入；列计数与统计一致 |
| TK-05 | 销售 test.sales（同店，非 owner） | 尝试拖拽非本人负责且自己非 owner 的工单 | 前端禁用或后端 403 回滚（以 §3.2 权限矩阵为准；注意现网店员可见全店工单但 status 写权限后端校验 owner/店长/admin） |
| TK-06 | 电气 test.electric（任务指派人） | 打开看板/列表 | 仅可见指派给自己任务的工单（与实测列表 total=1 一致），不可改非负责工单状态 |
| TK-07 | 任意 | 关键字 `TK20261225000003` / `SO20261225-0001` / 客户名 | 均命中（后端 keyword 四字段） |
| TK-08 | 任意 | 新增负责人=我、分类=维修、SLA=已超时 筛选 | 结果与统计条一致；URL 可分享，刷新保留 |
| TK-09 | admin | 新建工单：选订单 SO…0001，填标题/描述提交 | toast 工单号；门店自动 SolarHub Kampot；响应/解决截止按 normal 计算（+4h/+72h）；默认负责人按确认后的规则 |
| TK-10 | admin | 新建工单不选订单也不选门店 | 后端 `store_or_order_required`，前端定位到门店选择并提示 |
| TK-11 | 任意 | 抽屉新建任务并选择负责人 test.electric | **回归 D1**：保存后任务显示负责人，`GET /tickets/:id` 任务 `assignee_user_id=71`，指派人收到通知 |
| TK-12 | 任意 | 优先级从普通改紧急（未结案工单） | 二次确认后 `response_due_at/resolve_due_at` 按 30/1440 分钟重算，卡片色条变化 |
| TK-13 | 移动端 375px | 浏览 + 用 ActionSheet 完成一次状态推进 + 拨打电话 | 无横向溢出；拨号链接正确；操作成功 |
| TK-14 | admin | SLA 设置修改普通响应分钟并保存 | `PUT /sla-rules/:id` 200；新建普通工单使用新值；非 admin 只读/无保存按钮 |

### 12.2 统计与非功能
- 四列 count 之和与同筛选 `GET /tickets` total 一致（注意 closed 默认时间范围开关需在 UI 明示口径）。
- 超时卡片/筛选/统计三者口径一致（以服务端时间字段为准，避免客户端时钟偏差）。
- 看板操作不影响旧「服务请求/服务工单/质保索赔」Tab 与售后权限菜单。

---

## 13. 里程碑建议

- **M1（看板 MVP + 缺陷修复）**：视图切换、四列卡片、现有筛选 + 负责人/超时筛选（依赖 §7.2）、拖拽与按钮流转、closed 重开（D2）、任务指派人缺陷修复（D1）、响应 SLA 展示（D4）、基础 stats 接口。
- **M2（调度增强）**：SLA 临期/超时视觉与筛选统计、改派、任务进度与逾期、泳道（负责人/优先级）、移动端 ActionSheet、超时通知扫描。
- **M3（售后一体化，待决策）**：项目工单接入（`project_id` + 项目搜索）、新旧售后模块/质保/回访打通、处理结论与客户评价、SLA 工作日历与升级策略。
