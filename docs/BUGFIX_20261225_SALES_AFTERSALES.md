# 2026-12-25 销售/施工/财务/售后缺陷修复文档

- 分支：`dev`（不触碰 `main`）
- 依据：用户缺陷清单 + `docs/PRD_SALES_OPPORTUNITY_KANBAN.md` 附录 A（P1–P6）、`docs/PRD_AFTERSALES_TICKET_KANBAN.md` §10（D1–D7）
- 基线：本地 HEAD `d620023`（与 PRD 核对版本一致），叠加 2026-12-25 上一批移交/提成改动（未提交）

---

## 缺陷 1【高】财务「确认收款」跳过验收自动结清（对应 P3）

- **现象**：`PJ202612-0019` 未施工、未验收，三期收款确认后项目被置为 `settled`，并自动生成质保单与 3 条回访。
- **业务影响**：资金动作可跳过交付与竣工验收，项目状态失真；质保提前启动，存在合规与维保风险。
- **根因**：`apps/backend/src/finance/service.js` `confirmReceipt` 在项目应收单无 `pending/partial`（全部核销）时，无条件调用 `projectService.markSettled()`；而正规结清入口 `project/service.js settleProject` 本有 `acceptance_required_for_settlement`（必须 `acceptances.result='passed'` 且状态为 accepted/grid_connected）门禁，两条入口规则不一致。
- **改动点**：
  1. 新增纯判定 `apps/backend/src/project/settlement-rules.js`：`canAutoSettleAfterReceipt({projectStatus, acceptancePassed})`，统一「收款核销自动结清」门禁口径（必须有 passed 验收且项目处于 `accepted/grid_connected`；已 settled 保持幂等）。
  2. `finance/service.js confirmReceipt`：全款收讫但不满足验收门禁时**不再调用 markSettled**，返回 `settled=null` 与 `settlement_pending={code:'acceptance_required_for_settlement'}`（语义＝「全款收讫，待验收后结清」）；财务视图收到该标记弹出 warning。
  3. 异常数据可识别：`listProjects` 对 `status='settled'` 但不存在 `result='passed'` 验收单的项目输出 `settlement_anomaly=true`；`ProjectsView.vue` 阶段列追加红色「异常结清」标签 + tooltip，看板/列表直接可见（覆盖 PJ202612-0019 类历史脏数据）。
- **验收标准**：
  - 未验收项目最后一笔收款确认后状态不变（如 quoted/contracted），响应含 `settlement_pending`，不生成质保/回访；
  - 验收 passed 且状态 accepted/grid_connected 后，收款确认可自动结清（或走 `/settle`），行为不退化；
  - 项目列表对无验收单的 settled 单显示「异常结清」，正常 settled 单不显示。

## 缺陷 2【高】签约前施工准备 UI 死锁（对应 P1）

- **现象**：`surveyed/quoted` 阶段，施工准备面板的工期/施工方法/里程碑/交底输入与「保存施工准备」按钮被禁用；队长排期入口依赖工期数据，而工期无法录入；合同创建又硬要求 `schedule_confirmed_at`，纯 UI 流程卡死（已 3 单复现，靠真实 token 调接口逃生）。
- **根因**：前后端口径不一致。后端 `saveConstructionPreparation` 明确允许状态 `surveyed/quoted/contracted/material_issued`（`project/service.js` L4646），`confirmConstructionSchedule` 同样允许 surveyed/quoted（L4474）；前端 `ProjectExecutionPanel.vue` 的 `canStructuralPrep/canElectricalPrep` 仅放行 `contracted/material_issued`（L122-125）。
- **改动点**：前端两个 computed 的状态白名单对齐后端，扩展为 `['surveyed','quoted','contracted','material_issued']`；队长「技术交底确认」`canCaptainConfirm` 维持 `contracted/material_issued`（后端 `confirmConstructionPreparation` 确有该状态门禁，不放宽）；排期确认 `canScheduleConfirm` 本已包含 surveyed/quoted，保持不变。
- **验收标准**：surveyed/quoted 下 admin/被指派结构或电气工程师可填写并保存工期/里程碑/交底；保存后被指派队长可在同阶段「确认排期」；合同创建的 `construction_schedule_confirmation_required` 阻塞经 UI 即可清除；contracted 后队长技术交底与开工链路不退化。

## 缺陷 3【中】勘测「到场 arrived」后阶段仍提示预约未确认（对应 P2）

- **现象**：双工程师到场调用 `/survey-appointment/arrive` 后 `appointment.status='arrived'`，阶段 blockers 仍输出 `survey_appointment_not_confirmed`，必须再点一次客户确认。
- **根因**：`stages.js stageBlockers` survey 阶段仅认可 `appointment.status === 'confirmed'`（L107），未把「工程师已到场」视为预约确认完成。
- **改动点**：blocker 判定改为 `['confirmed','arrived'].includes(appointment.status)`；到场即代表预约已实际执行，满足该阶段校验（不强制回写状态，保留 arrived 业务语义与审计）。
- **验收标准**：arrived 状态下 survey 阶段不再出现 `survey_appointment_not_confirmed`；`pending` 等未到场状态仍阻塞；新增 `node --test` 纯函数用例覆盖。

## 缺陷 4【中】收款「确认到账」与核销交互断裂（对应 P4）

- **现象**：未先做财务收款录入/收据确认时，项目收款计划行点「确认到账」固定返回 `409 payment_not_received`。
- **根因**：后端 `confirmPaymentPlan` 已支持请求体 `received_amount`（取 `plan.received_amount / 应收已收 / body.received_amount` 最大值，不足才报错，`project/service.js` L4391-4398），但前端 `ProjectDetailView.vue confirmPlan` 固定提交 `{}`，没有录入实收金额的入口。
- **改动点**：`confirmPlan(row)` 改为弹出金额录入框（默认填入剩余应收 `amount - received_amount`，校验为正数且 ≥ 剩余），确认后 `POST .../payment-plans/:id/confirm {received_amount}`；后端无需改动。
- **验收标准**：无需前置核销，店长在弹窗填入足额实收即可确认到账并把计划置 paid；金额不足时后端 `payment_not_received` 的 details 仍由统一错误处理提示；取消弹窗不发请求。

## 缺陷 5【中】售后工单三缺陷（对应 D1/D2/D3）

- **D1 新建任务负责人未入库**：HEAD 源码全链路（`TicketDrawer.vue` 选项 `:value="u.id"` → 提交 `assignee_user_id` → `ticket-service.createTask` 落库 → 通知）核对**字段映射已正确**（该模块由 `f8d1325` 引入）。线上复现的旧包疑似部署版本旧于/异于 HEAD（与缺陷 6 同源）。本次做两项加固：① 前端提交前将 id 显式 `Number()` 归一；② 后端 `createTask/updateTask` 兼容历史缓存前端可能发送的 `assignee_id` 别名（保守兼容，标注待新版全量部署后可移除）。验收以重新部署后手工用例 TK-11 为准（新建带负责人任务 → 详情 `assignee_user_id` 正确、指派人收到通知）。
- **D2 已关闭工单无「重新打开」入口**：`TicketDrawer.vue` 重开按钮 `v-if` 仅含 `in_progress/resolved`，补充 `closed`（复用 `reopenTicket → PATCH {status:'open'}`，后端已支持 closed→open），并加重开确认文案。
- **D3 默认负责人固定为最早店长 uid14**：`createTicket` 的 `findStoreManager ... ORDER BY id LIMIT 1` 保持为最终兜底；默认指派规则调整为优先级：
  1. 建单显式传入且为本门店 active 店长的 `owner_user_id`（前端新建工单弹窗新增可选「负责人」下拉，选中订单/门店后可选，默认当前店长本人）；
  2. 创建人本人是本门店店长 → 默认归创建人（测试店长自建单不再落入真实店长 uid14 队列）；
  3. 兜底沿用本门店最早创建的在职店长（兼容店员建单等历史口径）。
  新增纯函数 `resolveDefaultTicketOwner` 并配单测覆盖优先级矩阵。
- **验收标准**：closed 工单抽屉显示「重新打开」且操作后状态变 open；新建任务选负责人后持久化并通知；店长建单默认 owner=本人，显式选择优先生效，无店长时兜底不报错。

## 缺陷 6【核对项】线上店员数据范围 vs 源码（对应 P6/PRD §3.2）

- **核对结论（基于本地 HEAD `d620023`，即 PRD 声明的核对基线）**：
  - `common/scope.js leadFilter/prospectFilter` 对 `store_manager` 与 `store_clerk` 统一返回**门店级过滤**（`store_id = user.store_id`），即店员**可读全店线索/商机**；`assertLeadWritable/assertProspectWritable` 才把**写操作**限制为本人 owner（店长本店）。
  - 因此线上 `test.sales(uid68)` 看到全店 8 线索/3 商机（含 owner=13/15）与当前 HEAD 源码**一致**；PRD §3.2「本地源码设计为仅本人」系把写权限函数误读为读过滤，特此纠正。
  - 前端列表均为服务端分页/过滤（`ScrollTable :loader` 直接请求列表接口），不存在前端按 owner 的额外过滤，符合 PRD「以后端列表实际返回为准」。
  - 店员可见「审批」菜单是 `permissions.js PAGE_CATALOG page:approvals roles=['store_manager','store_clerk']` 的既定设计（用于认领/流失申请与查看本人申请结果），非越权。
- **处理**：本期**不收紧 scope**（收紧会改变线上已验证口径，且「店员仅本人」属待业务裁决的口径变更，需产品书面确认后另起迁移）；仅在 `scope.js` 补充注释明确「读＝同店全量、写/移交＝owner+角色」，避免再次误读。若业务最终裁决为「仅本人」，改动点唯一：`leadFilter/prospectFilter` 对 `store_clerk` 增加 `owner_user_id = user.id`（公海线索需另行保留 `owner_user_id IS NULL` 可见性），并补列表测试。
- **遗留核对**：www.heitu.tech 线上实际部署 commit/迁移版本无法在当前沙箱登录核对；需运维确认线上部署包 ≥ `d620023` 且迁移 116/119 已执行（D1 线上现象很可能来自旧前端包）。

## 缺陷 7【缺口项】

- **7.1 商机「预计成交日期」`expected_close_date`（本期实施）**：迁移 `120_prospect_expected_close_date.sql` 给 `prospects` 加 `expected_close_date DATE NULL` + 索引；`prospect-service` 转化插入与 `updateProspect` 支持该字段（`YYYY-MM-DD` 校验，空值置 NULL）；`ProspectsView.vue` 编辑弹窗加日期选择器，列表加列（移动端横向滚动已有）。
- **7.2 新售后工单关联项目订单（本期不做模型合并）**：PRD §11 Q1/Q2 明确「新旧售后模块关系、`project_id` 建模」待产品决策；项目类售后当前由旧「服务请求/服务工单」（`service_requests.project_id/sales_order_id`，迁移 098）承载。本期不擅自加 `project_id` 多态模型，避免双写与口径分裂；已在本文件记录推荐方案（`aftersales_tickets` 加可空 `project_id` + 项目单搜索 + 与旧模块边界/迁移），待业务确认后单独立项。

---

## 回归测试计划

1. `node --test`：新增 `test/project/stage-blockers.test.js`、`test/project/settlement-rules.test.js`、`test/aftersales/default-owner.test.js`；回归 `test/sales-rules`（25）、`test/commission`（36）及仓库既有全部 `npm test`。
2. 前端 `npm run build` 必须通过；改动 Vue 文件 IDE 诊断 0。
3. 人工/联调矩阵（需本地 MySQL，沙箱当前无法启动 `D:\mysql`）：按上文各缺陷验收标准 + PRD §10/§12 用例（TK-11、P1–P4 路径）在 PC 与 375px 视口走查。
4. 数据修复建议（线上脏数据，需运维执行前备份）：`PJ202612-0019` 类「settled 无 passed 验收」单据，业务确认后可选择：补验收记录，或回退状态到 `grid_connected/accepted` 待真实验收；本期代码只做异常标记，不自动改历史数据。

---

## 13. 本地真实环境运行时回归补充（2026-12-25，MySQL 已启动 + 迁移全量应用 + 7200 实跑）

用户启动本地 MySQL 后，已实际执行 `npm run migrate` 并在 7200 端口运行最新后端、5273 端口 Vite 前端，完成真实 HTTP + 浏览器双视口验证。期间额外发现并修复 2 个仅在真实运行时暴露的问题：

1. **迁移环境漂移处理**：本地库 `schema_migrations` 停在 111（含重复 050 共 112 行），但 112 的列/索引/表已存在（`Duplicate column name 'sale_status'`）。核对 112 全部对象（`products.sale_status`、`idx_products_sale_status`、`procurement_product_attributes`）均已存在后，按 migrate.js 相同 sha256 算法补记 112 校验行，迁移继续应用 113–122 成功。**未手工改任何业务表结构。**
2. **【真实缺陷·已修】审批中心 UNION 排序规则冲突**：新审批表 119 与既有 `prospect_loss_requests`（114 建表未指定 COLLATE）、113–116 共 10 张表在 MySQL 8 默认 `utf8mb4_0900_ai_ci` 实例上与全库 `utf8mb4_unicode_ci` 表做 UNION 字符串合并时报 `ER_CANT_AGGREGATE_NCOLLATIONS`（审批列表 500）。
   - 新增迁移 `121_fix_approval_new_tables_collation.sql` 转换 119 两张新表；
   - 全库扫描发现另有 10 张 113–116 表为 0900 排序规则，新增 `122_normalize_schema_collation.sql` 统一 `CONVERT TO ... utf8mb4_unicode_ci`；
   - 修复后服务层实测 `ownership_transfer/project_create/prospect_loss/lead_claim/all` 审批列表全部 200。
3. **【真实缺陷·已修】无商机工单建单 INSERT 占位符错位**：`unbound-project-service.js` 的 INSERT 在 `'created'` 字面量前多写一个 `?`，导致 `'created'` 写入 `requirements`、需求文本写入 `status`（E2E 首跑项目 PJ202612-0018/0019 实测发现）。已修正 VALUES 占位符数量并经第二轮真实审批建单验证：PJ202612-0020 `status=created`、`requirements/remark/capacity_kw/has_grid_connection/created_by` 全部正确（ALIGNMENT PASS）。

### 13.1 真实链路证据（HTTP + 浏览器）

- HTTP E2E（临时 admin uid66 / 店长 uid67，验证后账号与单据已全部清理，PS0003 测试日期已复原）：
  - 店长把销售 uid13 名下线索移交给自己 → `202 pending_admin`；店长审批 → `403 approval_forbidden`；admin 审批 → 200，线索 owner 实际变更为 67，审计/流水齐全；
  - 无商机工单申请 → `202 PCR20261225-0003` → admin 审批 → 200 并创建项目，字段对齐校验通过；
  - `PATCH /project/prospects/6 {expected_close_date:'2026-12-31'}` → 200 且列表/表格真实显示；非法日期 `2026-13-99` → `400 invalid_expected_close_date`。
- 浏览器（PC 宽屏子代理 + 388×624 手机视口 legacy 浏览器桥）：
  - PC：项目列表 PJ202612-0020 阶段标签正常、无「异常结清」误标；新建项目弹窗双模式切换与无商机字段整齐；审批中心筛选含两类新业务且 PCR 单据可见；售后建单负责人下拉（仅店长）、任务指派人持久化显示、closed 态橙色「重新打开」按钮 + 确认回流全部 PASS；控制台无 error。
  - 手机 388px：项目页/商机页/零售开单弹窗/售后建单弹窗页面级 `scrollWidth=388`（0 横向溢出），弹窗宽 364/388；零售弹窗确认无「绑定商机」任何字段；商机表「预计成交」列与真实值渲染；售后弹窗含负责人字段。
- 自动化：`node --test` 规则/提成相关 **72/72 通过**；`npm test` 全链（procurement 29、pdm 9、sellable 13、规则 36）在 MySQL 启动后全部通过；`npm run build` 成功；IDE 诊断 0。

> 说明：本地 7200 后端由本次回归重新以最新代码启动（`npx egg-bin dev --port=7200`，后台任务）；用户原 7200 dev 进程因 `src/` 不在 egg 默认监听目录、本轮修复未热加载，已在取得端口归属证据后重启。线上发布仍需执行迁移 **119–122** 并重新构建前端。
