# 销售漏斗（线索→商机→订单）、提成机制与门店目标体系评审报告

- 评审日期：2026-12-26
- 评审范围：`apps/backend`（project / sales / targets / finance / common）、`apps/frontend` 相关页面、数据库迁移 048–124、`docs/` 既有设计文档
- 评审方式：全量走读核心代码 + 数据库结构核对 + 光伏/零售行业公开实践对照
- 说明：本报告**只做评审与建议，未改动任何代码**。所有结论均附代码位置，可点击核对。涉及"钱会不会发重"的部分需要财务/业务负责人结合实际发放记录确认，报告中已标注待确认项。

---

## 一、一页纸结论（早上先看这页）

总体判断：**系统的"管控骨架"是科学的（问卷分级、重复商机审批、提成幂等与冲正、规则按月版本化、绩效改进闭环），但"业务事实口径"和"激励/目标的科学性"存在 3 个必须尽快处理的硬伤，以及若干中等级别问题。**

### 四个直接回答

| 你问的问题 | 结论 | 一句话原因 |
|---|---|---|
| 线索转商机流程合理吗？ | **基本合理，但有一个"侧门"在破坏漏斗数据** | 正门有完整度+5题问卷+重复审批，设计严谨；但旧的"转为客户"入口仍在使用，可跳过问卷直接造一个 `won` 商机 |
| 商机转订单流程合理吗？ | **链路能跑通，但"赢单"和"下单"是两套互不同步的事实** | 报价转订单不会自动赢单，手动赢单也不要求有订单；漏斗成交数（`won_at`）和业绩成交额（已确认订单）永远对不上，且可手工注水 |
| 提成方式合理吗？ | **规则设计细，但当前两套提成并行且月度账单相加，有重复发钱/对账风险；发放节奏与光伏长账期不匹配** | V1 逐单提成与 V2 商机聚合提成对同一批订单按几乎相同费率各算一遍，月度账单把两者直接相加；V2 跑批还没有月份过滤，每月全量累计重算 |
| 门店目标合理吗？ | **闭环完整但制定方法粗放、归因有错位、审批不对称** | 全员默认 $3000、门店目标=人数×3000 兜底，缺自下而上的容量测算；个人业绩按"开单人"归属，与提成按"商机归属人"不一致；店长可直接改门店目标，改店员目标却要 admin 审批 |

### 最紧急的 3 件事（建议本周内决策）

1. **立即冻结月度提成账单的"合计"数字口径**：账单目前把 V1 订单提成 + V2 商机结算 + 店长提成**相加后输出"合计（按系统双口径汇总）"**（[scheduled-jobs.js#L132-L170](file:///d:/workspace/github/solar-setup/apps/backend/src/common/scheduled-jobs.js#L132-L170)）。同一笔项目订单在 V1 和 V2 用的是同一套 2.1%+0.4% 费率，**若财务按这个合计发钱，提成约翻倍**。在确定唯一发放台账前，建议账单只分段展示、不输出总计，并标注"两套台账不得相加"。
2. **确认 V2 月度跑批是否已被用于实际发放**：V2 每月跑批会把门店**历史上全部商机的全部订单**重新累计结算一遍（[prospect-commission-service.js#L557-L565](file:///d:/workspace/github/solar-setup/apps/backend/src/project/prospect-commission-service.js#L557-L565)、[#L234-L247](file:///d:/workspace/github/solar-setup/apps/backend/src/project/prospect-commission-service.js#L234-L247)），且跨月结算单都保持 `active`，月度账单按当月 `active` 汇总——同一笔历史订单会在每个月的账单里重复出现。**需要财务确认：过去几个月是否有人依据 V2 结算单或账单合计实际付款？** 若有，需要先做一次全量对账再决定切换。
3. **统一"成交"事实源**：建议以"首张项目销售订单确认"为唯一成交事件，自动把关联商机置为 `won`；手动赢单保留为"线下成交/无订单成交"的审批例外。否则漏斗转化率、目标达成、提成归属长期对不上账。

### 问题优先级总表

| 编号 | 问题 | 严重度 | 类型 | 建议处理时点 |
|---|---|---|---|---|
| P0-1 | V1/V2 双轨提成并行，月度账单合并相加，存在重复发放风险 | 🔴 高 | 资金风险 | 立即 |
| P0-2 | V2 月度跑批无业务月份过滤，累计金额跨月重复进入账单 | 🔴 高 | 资金/数据 | 立即 |
| P0-3 | 赢单与订单互不联动，漏斗成交与业绩成交两套口径 | 🔴 高 | 数据一致性 | 本周决策，短期改 |
| P1-4 | 目标业绩按 `o.created_by` 归因，与提成按商机归属人不一致，代操作抢业绩 | 🟠 中高 | 公平/绩效 | 1–2 周 |
| P1-5 | 线索"转为客户"侧门绕过问卷与漏斗；线索无"已转化"终态 | 🟠 中高 | 流程漏洞 | 1–2 周 |
| P1-6 | 个人提成全款到账才一次性计提，无里程碑释放/部分 clawback/毛利导向 | 🟠 中高 | 激励科学性 | 下月迭代 |
| P1-7 | 目标 $3000 一刀切、门店目标按人头兜底、新人爬坡靠人工、审批不对称 | 🟠 中高 | 目标科学性 | 下月迭代 |
| P1-8 | "转化率"公式量纲错误（当量÷客户数）；漏斗指标不进考核、时间口径不一 | 🟡 中 | 指标科学性 | 2–4 周 |
| P2-9 | 团队奖金池 100% 门槛悬崖 + 人均平分，搭便车与临界点问题 | 🟡 中 | 激励设计 | 排期 |
| P2-10 | 跨月退款不追溯已考核月份，PIP 结论可能失真 | 🟡 中 | 绩效严谨性 | 排期 |
| P2-11 | 一店多店长时店长提成快照每人一份全额 | 🟡 中 | 资金风险 | 排期 |
| P2-12 | 商机状态机宽松、文档与实现漂移（零售脱钩/一商机一单） | 🟢 低 | 可维护性 | 排期 |

---

## 二、评审范围与方法

1. 走读销售主链路代码：线索（leads）→ 商机（prospects）→ 报价（quotes）→ 销售订单（sales_orders）→ 项目工单（projects）→ 收款（receipts）→ 提成（commission）→ 目标绩效（targets/performance）。
2. 核对数据库迁移 048、050、053、060、063、070–072、096–098、113–115、119、124 的表结构与默认值。
3. 核对定时任务、站内/邮件账单、前端关键页面（LeadsView、ProspectsView、CommissionsView、MonthlyTargetsView）。
4. 对照光伏销售提成、CRM 漏斗阶段门禁、销售配额制定、佣金追回（clawback）的公开行业实践（来源见第八节）。

> 口径说明：系统存在两套提成台账，下文简称 **V1（逐单订单提成，表 `commission_records`）** 与 **V2（商机聚合结算，表 `prospect_commission_settlements` + 店长快照 `manager_commission_snapshots`）**。

---

## 三、现有业务流程还原（As-Is，基于代码）

```
【线索 leads】状态：new/unassigned/assigned/contacted/qualified/disqualified/lost_lead（迁移060）
   │
   ├── 正门：POST /leads/:id/qualify（必须 status=qualified + 资料完整 + 5题问卷 + 重复商机审批）
   │        → prospects(status=in_progress)
   │          owner=线索负责人；converter=当前操作人；converted_at=NOW()
   │          代码：prospect-service.js#L146-L204
   │
   └── 侧门：POST /leads/:id/convert（旧"转为客户"，前端按钮仍在）
            → 直接建 customers，并自动造一个 status=won 的商机（无问卷、无订单、无金额校验）
            代码：project/service.js#L2361-L2389；入口 routes.js#L1254；前端 LeadsView.vue#L541-L565

【商机 prospects】in_progress / won / lost / hold
   │  手动赢单 POST /prospects/:id/win → 写 won_amount/won_at，线索回写 qualified + converted_at
   │  代码：prospect-service.js#L505-L591
   │  ⚠ 下单/订单确认都不会自动调用赢单；赢单也不检查订单

【报价 quotes】approved 后
   └── POST 报价转销售单 createOrderFromQuote
          → sales_orders(status=draft)，prospect_id 继承自 projects.prospect_id
          → created_by = 当前操作人（不一定是商机 owner！）
          → projects.sales_user_id 也被改写为当前操作人
          → 一商机仅允许一张非取消订单；零售单禁止绑商机（119 规则）
          代码：sales/service.js#L341-L521

【订单 sales_orders】draft → confirmed（店长确认）
   └── confirmOrder → settleOrderAfterPayment
          → 实际回款 < 订单总额：deferred（不计提）
          → 全款到账：按"回款金额 × 2.5%"生成 V1 commission_records（幂等：每单至多一条）
          代码：sales/service.js#L523-L535；commission-service.js#L184-L329

【月度】
   ├── 每月最后一天 23:59（柬埔寨时间）：runMonthlyCommissionJob
   │     1) V2 runMonth：全量重算所有门店所有历史商机的聚合结算 + 店长到账提成快照
   │     2) 汇总 V1 + V2 + 店长快照，按人相加，发"合计（双口径汇总）"账单
   │     代码：scheduled-jobs.js#L116-L203
   └── 每月 1 日 00:20：runPerformanceEvaluationJob，评估上一自然月 PIP
         代码：scheduled-jobs.js#L210-L248；performance-service.js#L375-L428
```

### 提成归因规则（V1，设计得比较细）

[ sales-rules.js#L144-L241 ](file:///d:/workspace/github/solar-setup/apps/backend/src/project/sales-rules.js#L144-L241)：

- **零售单**：无个人提成，只计门店团队业绩（L165-L168）。
- **项目单但未绑商机**：项目创建人拿 100% 个人提成（L172-L182）。
- **项目单且绑商机（常规）**：商机跟进人 `prospects.owner_user_id` 拿 owner 份额（默认 2.1%）；线索转化操作人 `prospects.converter_user_id` 拿线索份额（默认 0.4%）；同一人不重复发线索部分（L185-L232）。
- **店长全程自做**（转化人=开单人=店长且商机未归属店员）：抑制个人提成，只拿店长到账提成，防止双重领取（L205-L229）。

### 目标与绩效口径

- 店员个人金额目标默认 **$3000/月**（[target-rules.js#L16](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/target-rules.js#L16)、[#L64-L89](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/target-rules.js#L64-L89)；迁移 [124_sales_target_performance.sql#L15-L47](file:///d:/workspace/github/solar-setup/apps/backend/database/migrations/124_sales_target_performance.sql#L15-L47)）。
- 门店目标 `rollup` 模式 = 全体在职店员生效目标之和（**没有目标行的新人也按 $3000 兜底计入**），见 [targets/service.js#L339-L371](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L339-L371)；旧门店为 `legacy_manual` = 手工目标 × 季节系数。
- 个人实际业绩 = 本人 `created_by` 的已确认订单总额 − 退款（[targets/service.js#L231-L257](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L231-L257)）；PIP 只考核这一个金额指标（[performance-service.js#L384-L397](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/performance-service.js#L384-L397)）。
- 团队奖金池 = 全店成交额 × 1%，**门店达成 100% 目标才全额发放，否则为 0**，池内由在职店员**平均分配**（[targets/service.js#L391-L402](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L391-L402)、[#L444-L449](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L444-L449)、[#L622-L626](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L622-L626)）。

---

## 四、做得科学、建议保留的设计（先肯定）

评审不是推翻重来，以下设计符合行业惯例，改动时应保留：

1. **线索转商机正门的质量门禁**：资料完整度校验（联系人/电话/意向/负责人）+ 5 题问卷（意愿/需求/预算/时间/决策权）自动定级 + 同客户重复商机需店长审批，符合 CRM "阶段进入必须有证据"的最佳实践。
2. **提成台账的财务级管控**：
   - `commission_records` 每单唯一、重复触发幂等跳过（[commission-service.js#L191-L194](file:///d:/workspace/github/solar-setup/apps/backend/src/project/commission-service.js#L191-L194)）；
   - 全款到账才计提，坏账暴露最低（现金制，适合分期/信用销售）；
   - 提成规则按月版本化、历史月份规则只读（[commission-service.js#L505](file:///d:/workspace/github/solar-setup/apps/backend/src/project/commission-service.js#L505)）；
   - 计提时固化 `qualification_json` 资格快照，事后规则/人员变动不影响已入账结果；
   - 退款有 `reversed` 冲正记录；店长自做单有防双领规则。
3. **店长到账提成按当月实际收款净额（扣退款）**：[prospect-commission-service.js#L412-L433](file:///d:/workspace/github/solar-setup/apps/backend/src/project/prospect-commission-service.js#L412-L433)，现金口径 + 退款扣减，方向正确。
4. **绩效改进闭环（PIP）**：连续未达标月数映射 warning→review→assistance→recovery_ready，豁免月"不增计数、不清零"中立处理，同月评估幂等，recovery 对象（线索/商机/订单）回收有审批与财务锁定，事件全程留痕。
5. **目标管理的基础机制**：个人目标本月显式 > 历史沿用 > 系统默认的优先级；店员目标变更必须 admin 审批并保存 `proposed_json/before_json`；门店 rollup 自动汇总，避免门店目标与个人目标脱节。
6. **促销/最低限价引擎与提成解耦**：提成基数取优惠后实付金额，避免"高标价高提成"。

---

## 五、问题详述与修改建议

### 🔴 P0-1　两套提成并行且月度账单合并相加，存在重复发放风险

**现象与证据**

- V1（逐单）默认规则：总费率 2.5%，其中线索提供人 16%（≈0.4%）、跟进人 84%（≈2.1%），见 [commission-service.js#L13-L17](file:///d:/workspace/github/solar-setup/apps/backend/src/project/commission-service.js#L13-L17)。
- V2（商机聚合）默认规则：商机归属人 2.10% + 线索归属人 0.40% + 店长到账 2.50%，见 [COMMISSION_V2_DESIGN.md](file:///d:/workspace/github/solar-setup/docs/commission/COMMISSION_V2_DESIGN.md) 与 [OPERATIONS.md](file:///d:/workspace/github/solar-setup/docs/commission/OPERATIONS.md)。
- 月度任务把两套个人提成用 `UNION ALL` 汇总到同一个 `employeeMap` 后相加，账单直接输出"合计（按系统双口径汇总）"，见 [scheduled-jobs.js#L132-L170](file:///d:/workspace/github/solar-setup/apps/backend/src/common/scheduled-jobs.js#L132-L170)。
- 前端"提成与成交量"页面也并列两个 Tab："订单提成（逐单计提）"与"商机结算（聚合提成）"，见 [CommissionsView.vue#L307](file:///d:/workspace/github/solar-setup/apps/frontend/src/views/sales/CommissionsView.vue#L307)、[#L395](file:///d:/workspace/github/solar-setup/apps/frontend/src/views/sales/CommissionsView.vue#L395)。
- 目标页的"提成合计"又是另一个口径：V1 个人提成 + 团队池人均（[targets/service.js#L407-L419](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L407-L419)、[#L640-L643](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L640-L643)），**员工在账单邮件、提成页、目标页会看到三个不同的"合计"**。

**业务影响**

- 同一笔项目订单，V1 在全款到账时计提一次 2.1%+0.4%，V2 月度跑批又按同一商机的订单金额计算一次 2.1%+0.4%。若财务按邮件"合计"或同时按两套台账付款，等于个人提成翻倍。
- 即使财务实际只认 V1，员工收到的账单显示虚高合计，会直接引发劳资争议；反之若只认 V2，则 V1 的冲正/幂等优势被闲置，且 V2 当前存在 P0-2 的月份缺陷。

**修改建议（保守、可回退）**

1. **立即（不改计算逻辑）**：调整账单模板——V1、V2、店长、团队池分段列示，**在唯一发放口径确定前不输出加总"合计"**，并在账单与提成页顶部加显著说明："订单提成与商机结算为同一提成的两套台账，不得重复发放"。
2. **本周内由财务确认唯一发放账本**，两个候选方向：
   - **方案 A（推荐，改动小、风险低）**：以 **V1 为唯一发放台账**（事件驱动、幂等、冲正、资格快照、与收款挂钩都已具备）；V2 保留为"试算/模拟/分析"工具，其 `runMonth` 仍可跑，但结算单不进入账单合计、不产生应付视图，账单只保留 V1 + 店长到账（店长部分 V1 没有，V2 快照是唯一来源，需保留）+ 团队池。
   - **方案 B（既定设计文档方向）**：以 **V2 为唯一发放台账**，则先补齐 V2 的增量月份口径（见 P0-2）、部分退款/部分回款释放、审批与应付状态，再把 V1 页面改为只读历史，账单只取 V2 + 店长。
3. **切换前做一次双跑对账**：按订单/商机对比 V1 的 `amount_basis/owner_amount/provider_amount` 与 V2 订单明细汇总，输出差异表，差异为 0（或差异原因全部可解释）后再切。需要的话我可以写一个只读对账脚本（放在 `scripts/`，不碰业务代码）。

---

### 🔴 P0-2　V2 月度跑批无业务月份过滤，累计金额跨月重复

**现象与证据**

- `runMonth` 选取跑批范围时，候选商机是该门店**全部历史**曾绑定项目/订单的商机，没有任何时间条件：[prospect-commission-service.js#L557-L565](file:///d:/workspace/github/solar-setup/apps/backend/src/project/prospect-commission-service.js#L557-L565)。
- `loadProspectBasis` 取该商机下订单时也是全量 `prospect_order_links` 关联，**没有订单确认月/回款月过滤**：[prospect-commission-service.js#L234-L247](file:///d:/workspace/github/solar-setup/apps/backend/src/project/prospect-commission-service.js#L234-L247)。
- 版本化（`superseded`）只在**同一 `rule_month` 内**生效：[#L307-L312](file:///d:/workspace/github/solar-setup/apps/backend/src/project/prospect-commission-service.js#L307-L312)。跨月跑批会为每个月各留一份 `status='active'` 的累计结算单。
- 月度账单按 `rule_month = 当月 AND status='active'` 汇总 V2：[scheduled-jobs.js#L144-L152](file:///d:/workspace/github/solar-setup/apps/backend/src/common/scheduled-jobs.js#L144-L152)。

**业务影响（举例）**

假设商机 PS-0001 在 2026-11 成交一张 $10,000 订单：

- 2026-11 月末跑批：11 月结算单 = $10,000 基数；
- 2026-12 月末跑批：12 月结算单**仍包含这 $10,000**（因为全量取单），账单 12 月又显示一次该笔提成；
- 2027-01 继续重复，直到该商机再无任何变化也照样每月重算。

这不是"累计快照"的正确呈现——累计快照可以存在，但**月度发放/账单只能取当月增量**，且必须明确标注"累计"属性。当前实现既没有增量列，也没有已结算订单标记。

**修改建议**

1. 先确认 V2 是否实际用于付款（见 P0-1 待确认项）。若已用于付款，立即暂停月度任务的账单汇总（可保留 `runMonth` 计算但停发合计账单，或给任务加开关）。
2. 明确 V2 结算单的会计语义并改造（二选一）：
   - **增量月度结算（推荐用于发放）**：结算基数只包含"本月新确认订单金额 + 本月新确认回款对应的提成基数 + 本月退款冲减"。建议新增结算明细表 `prospect_commission_settlement_items`（settlement_id、order_id、order_month、event_type=order/receipt/refund、amount、is_new），主单存当月增量与累计两列，保证可审计、可重跑。
   - **累计快照（仅用于对账分析）**：每月出累计单，但必须增加 `cumulative_amount`、`settled_before_amount`、`monthly_increment_amount` 三列；账单/应付只取 `monthly_increment_amount`，汇总时按商机去重取最新版本，避免同一笔在多个月份 active 重复求和。
3. 跑批候选范围同步收敛：只处理"当月有新订单/新回款/新退款/规则变更"的商机，而不是全店全量，性能与数据语义同时改善。

---

### 🔴 P0-3　"赢单"与"订单"两套事实互不同步，漏斗与业绩对不上

**现象与证据**

- 报价转订单 `createOrderFromQuote` 全程不更新 `prospects.status`：[sales/service.js#L417-L505](file:///d:/workspace/github/solar-setup/apps/backend/src/sales/service.js#L417-L505)；订单确认 `confirmOrder` 同样不更新（[#L523-L535](file:///d:/workspace/github/solar-setup/apps/backend/src/sales/service.js#L523-L535)）。
- 全局只有手动赢单接口会置 `won`：[prospect-service.js#L565-L591](file:///d:/workspace/github/solar-setup/apps/backend/src/project/prospect-service.js#L565-L591)，且 `winProspect` **不要求存在订单、不校验 won_amount 与订单金额关系**（[#L505-L560](file:///d:/workspace/github/solar-setup/apps/backend/src/project/prospect-service.js#L505-L560)）。
- 反过来，转订单只要求报价 `approved`，**不要求商机已 won**（[sales/service.js#L355](file:///d:/workspace/github/solar-setup/apps/backend/src/sales/service.js#L355)）。
- 统计口径因此分裂：
  - 漏斗"商机成交数" = 当月 `won_at` 的商机数（[targets/service.js#L221-L229](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L221-L229)），可手工制造；
  - 业绩"成交额" = 当月确认订单 `total_amount`（[#L239-L256](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L239-L256)），由订单状态与退款严格决定；
  - 两者没有任何一致性校验。
- 另有旧"转客户"侧门会直接写入 `won` 商机（见 P1-5），进一步放大差异。

**业务影响**

1. 销售走完报价→下单→收款，商机看板可能还停在"跟进中/报价中"，漏斗最后一级转化率失真，管理者看不到真实 pipeline。
2. 销售也可以不建单、不收款，直接点"赢单"做大漏斗成交数字（`won_amount` 手填），漏斗指标失去考核可信度。
3. 同一笔成交在"漏斗报表"和"财务业绩"里金额、月份都可能不同，月度经营会需要人工对数。

**修改建议（分步、兼容，符合最小改动原则）**

1. **第一步（只加校验与提示，不阻断，观察 2–4 周）**：
   - `winProspect` 时若该商机已有确认订单：校验 `won_amount` 与订单应付/合同金额差异，超过阈值（建议 $10 或 1%，可配置）要求必填差异原因；
   - 若该商机没有任何非取消订单：弹窗提示"尚未创建订单，确认仅用于登记线下成交？"，要求二次确认 + 选填凭证。
2. **第二步（建立自动成交事实）**：在 `confirmOrder` 事务内（或订单首次确认时），若订单关联 `prospect_id` 且商机非 `won/lost`，自动执行赢单：`status='won'`、`won_at = COALESCE(won_at, 订单 confirmed_at)`、`won_amount = 订单成交金额`，并复用 `winProspect` 的客户同步逻辑（抽公共函数，避免两套实现）。已 `lost` 的商机需先审批 reopen。
3. **第三步（统一统计口径）**：
   - "商机成交数/成交额"默认改为以**首张关联销售订单确认事件**为准（按 `prospect_id` 去重，成交月=首单确认月，金额=订单金额−退款）；
   - 手动赢单且始终无订单的，单独计入"线下登记成交"分类，不与订单成交混在一个指标；
   - 看板增加"已赢单未下单 / 已下单未赢单"两个异常清单，供店长每日清理。
4. 状态机收敛可与本项一起做（见 P2-12），但建议分两次上线，降低风险。

---

### 🟠 P1-4　业绩归因按"开单人"，与提成归因按"商机归属人"错位

**现象与证据**

- 个人目标实际值的过滤条件是 `o.created_by = ?`：[targets/service.js#L133](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L133) 与 [#L236](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L236)。
- 但 V1 提成归属取的是 `prospects.owner_user_id`（跟进人）与 `prospects.converter_user_id`（转化人）：[sales-rules.js#L185-L188](file:///d:/workspace/github/solar-setup/apps/backend/src/project/sales-rules.js#L185-L188)。
- 报价转单时，订单 `created_by` 写的是**当前操作人**，并把 `projects.sales_user_id` 也改成当前操作人：[sales/service.js#L448-L457](file:///d:/workspace/github/solar-setup/apps/backend/src/sales/service.js#L448-L457)、[#L489-L493](file:///d:/workspace/github/solar-setup/apps/backend/src/sales/service.js#L489-L493)，**没有从商机继承 owner**。
- 权限上，报价转单 `storeTeam`（店长+店员）可操作（[sales/routes.js#L84](file:///d:/workspace/github/solar-setup/apps/backend/src/sales/routes.js#L84)），而订单确认 `POST orders/:id/confirm` 仅 `store_manager`（admin 隐式放行，权限表可另行授权），见 [sales/routes.js#L8](file:///d:/workspace/github/solar-setup/apps/backend/src/sales/routes.js#L8) 与 [#L85](file:///d:/workspace/github/solar-setup/apps/backend/src/sales/routes.js#L85)、[auth.js#L80-L92](file:///d:/workspace/github/solar-setup/apps/backend/src/common/auth.js#L80-L92)。店长帮店员点"转单"是日常高频场景。

**业务影响（典型场景）**

店员 A 跟进商机 PS-0009（owner=A），报价审批通过后店长 B 帮忙执行"转销售单"并确认：

- 提成：按商机归属发给 A（正确）；
- 目标/PIP：这笔 $8,000 业绩因 `created_by=B` 算到 B 名下，A 的个人成交额为 0；若当月 A 其他单少，可能被误判连续未达标，进入 warning/review 甚至 recovery 流程；
- 店长 B 的门店目标本来就用全店口径，不受影响，但**个人绩效案例（B 作为 store scope 考核的是门店实际值）也不冲突——冲突集中在店员层面**。

这是会直接影响员工对系统信任度和劳资公平的问题，建议优先于其他激励优化处理。

**修改建议**

1. **统一归因优先级**（项目订单）：
   `业绩归属人 = COALESCE(prospects.owner_user_id, projects.sales_user_id, sales_orders.created_by)`；
   零售单（无项目/无商机）维持 `created_by`。
2. **数据模型小改**：给 `sales_orders` 增加 `sales_user_id`（业绩归属人）与 `operated_by`（实际开单人，审计用）两列；转单时 `sales_user_id` 从商机 owner 继承（商机为空时取项目 sales_user），`created_by` 保留为操作人语义不变（避免破坏审计与现有查询）。订单列表/目标/看板/提成统一读 `sales_user_id`，`created_by` 仅用于审计。
3. **历史数据回填**（一次性迁移脚本，先 SELECT 核对再 UPDATE）：
   ```sql
   UPDATE sales_orders so
   JOIN projects p ON p.sales_order_id = so.id
   LEFT JOIN prospects pr ON pr.id = COALESCE(so.prospect_id, p.prospect_id)
   SET so.sales_user_id = COALESCE(pr.owner_user_id, p.sales_user_id, so.created_by)
   WHERE so.sales_user_id IS NULL;
   ```
4. **代操作分成（可选，需你拍板）**：若店长/助理代转单确实付出劳动，可在提成规则中增加"代操作服务费"小比例（如 0.2%）归操作人，从管理提成或总池中列支，而不是抢走整单业绩归属。
5. 同步修正个人漏斗指标的归属：当前新增线索/转商机/商机成交计数在个人口径下**完全没有按人过滤**（[targets/service.js#L211-L229](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L211-L229) 三个查询都没有 owner 条件，只有成交额有），个人目标页若展示这些数字会是全店数，需一并按 `leads.owner_user_id` / `prospects.owner_user_id` 补齐过滤。

---

### 🟠 P1-5　线索"转为客户"侧门绕过问卷门禁；线索缺少"已转化"终态

**现象与证据**

- 旧接口 `POST /project/leads/:id/convert` 仍挂载且 `storeTeam` 可用：[routes.js#L1254](file:///d:/workspace/github/solar-setup/apps/backend/src/project/routes.js#L1254)；服务实现 `convertLeadToCustomer` 会直接建档客户，并在无商机时**插入一条 `status='won'`、带 `won_at=NOW()` 的商机**：[project/service.js#L2375-L2389](file:///d:/workspace/github/solar-setup/apps/backend/src/project/service.js#L2375-L2389)。
- 前端线索列表同时存在"转为商机"（正门，问卷弹窗）和"转为客户"（旧弹窗）两个按钮：[LeadsView.vue#L393-L419](file:///d:/workspace/github/solar-setup/apps/frontend/src/views/customers/LeadsView.vue#L393-L419)、[#L541-L565](file:///d:/workspace/github/solar-setup/apps/frontend/src/views/customers/LeadsView.vue#L541-L565)、[#L962](file:///d:/workspace/github/solar-setup/apps/frontend/src/views/customers/LeadsView.vue#L962)、[#L971-L998](file:///d:/workspace/github/solar-setup/apps/frontend/src/views/customers/LeadsView.vue#L971-L998)。
- 线索状态机没有 `converted` 终态：迁移 060 把旧 `converted` 统一并入 `qualified`（[060_lead_status_migration.sql#L4-L11](file:///d:/workspace/github/solar-setup/apps/backend/database/migrations/060_lead_status_migration.sql#L4-L11)）；转商机成功后 `qualifyLead` **不更新 `leads.status`**（[prospect-service.js#L176-L192](file:///d:/workspace/github/solar-setup/apps/backend/src/project/prospect-service.js#L176-L192)）；`leads.converted_at` 只在后续手动赢单时才写入（[#L572-L573](file:///d:/workspace/github/solar-setup/apps/backend/src/project/prospect-service.js#L572-L573)），语义实际是"赢单时间"而非"转商机时间"。

**业务影响**

1. 销售可以不填问卷、不做完整度校验、不经重复商机审批，一键制造 `won` 商机，商机等级体系、问卷评分、漏斗成交率全部可被绕过。
2. 已转商机的线索仍长期挂在 `qualified` 状态，"合格未转化线索池"和线索→商机转化率分母虚大；且同一条线索可能既走侧门造 won 商机、又走正门触发 `prospect_exists` 冲突，用户体验混乱。
3. 代操作时 `converter_user_id` 记录的是点击人而非线索归属人，影响线索提成份额归属（见 P1-4 第 4 点）。

**修改建议**

1. **收敛入口（建议二选一）**：
   - **推荐**：前端下线"转为客户"按钮，后端把 `/convert` 标记 `@deprecated` 并改为内部兼容（仅允许 admin 调用或直接复用 `qualifyLead` 的校验链），确保所有商机都经过统一门禁；
   - 若业务上确有"极简快速建档"场景（如门店自然到店零售客户），把该入口改造为"快速转商机"：仍创建 `in_progress` 商机（**禁止直接 won**），问卷允许 24 小时内补填，未补填前商机等级默认 C 且不计入漏斗成交，重复客户审批规则保持不变。
2. **线索转化标记用派生字段而非再加状态**：推荐不改状态枚举，用"是否存在 prospects 行" + `prospects.converted_at` 作为"已转化"判据；线索列表增加"已转商机"标签（`EXISTS(SELECT 1 FROM prospects WHERE lead_id=leads.id)`），可转商机筛选排除已转化线索。若团队更倾向显式状态，可新增 `converted` 状态并在 `qualifyLead` 同事务更新，但要同步迁移 060 建立的 `business_status_rules` 与所有统计 SQL，改动面更大，需谨慎。
3. **转化贡献人可选择**：转商机弹窗默认归属人=线索 owner；店长代操作时允许修改"线索贡献人"（默认仍为 owner），`converter_user_id` 仅记录实际操作人用于审计；提成取"贡献人"字段而非操作人（需新增 `lead_contributor_user_id` 或明确 converter 语义=贡献人并在代操作时传 owner）。

---

### 🟠 P1-6　提成发放节奏、追回机制与毛利导向不足

**现状**

- 个人提成在订单**全款到账后一次性**按累计回款计提：未全款时 `deferred`（[commission-service.js#L210-L215](file:///d:/workspace/github/solar-setup/apps/backend/src/project/commission-service.js#L210-L215)），全款后插入记录（[#L260-L329](file:///d:/workspace/github/solar-setup/apps/backend/src/project/commission-service.js#L260-L329)）。
- 退款冲正依赖订单级 `reversed`，未见按部分退款/部分回款的分批释放与追回余额机制。
- 提成基数是收入（回款额）；系统已具备毛利数据基础——`products.cost_price` 与 `products.gross_margin`（新建产品默认 30%，迁移 [096_product_gross_margin.sql](file:///d:/workspace/github/solar-setup/apps/backend/database/migrations/096_product_gross_margin.sql)），订单行可据此汇总成本/毛利，且已有最低限价与促销引擎，但毛利目前不进入提成计算。
- 零售单完全没有个人提成（[sales-rules.js#L165-L168](file:///d:/workspace/github/solar-setup/apps/backend/src/project/sales-rules.js#L165-L168)）。

**行业实践对照（来源见第八节）**

- 光伏销售提成常见三种基数：**按瓦数**（closer 约 $0.20–0.50/W、setter 约 $0.05–0.15/W）、**按合同额百分比**（示例 4%）、**超底价分成**（redline，常见销售拿超出部分的约 40%）。
- 发放节奏普遍**里程碑化**：签约/定金、设备到场/安装、并网验收（PTO）分段释放；取消/退款/并网前退单配套 **clawback**（按未履约比例追回，可从未来提成抵扣）。
- 对分期、长账期、信用风险客户，**按现金回款发放**坏账暴露最低，这与系统现有"全款才计提"的保守方向一致——问题不是现金制，而是"必须 100% 全款才一次性发"对销售激励滞后（柬埔寨光伏项目从定金到尾款周期可能数月，销售在漫长周期内零提成现金流）。

**修改建议（保持 V1 主结构，规则可配置，默认值兼容现状）**

1. **里程碑释放（推荐优先做）**：在 `commission_rules` 增加 `payout_milestones` 配置，例如：
   - 定金/首期款到账：释放应得提成的 30%；
   - 设备签收/安装完成（接项目工单节点）：释放 30%；
   - 全款到账/并网验收：释放剩余 40%。
   - 默认配置 `[{event:"fully_paid", pct:100}]`，与现状完全一致，门店可按月规则调整。
   - `commission_records` 增加 `released_amount`、`remaining_amount`、`release_stage`，每次收款/节点事件做幂等释放；每次释放写明细流水（或新增 `commission_release_items`）。
2. **部分退款 clawback**：退款完成时按退款占订单额比例冲减未释放提成；已释放部分生成 `clawback_amount`，优先从该员工未来提成中抵扣，账单展示"本期应发 / 追回往期 / 实发"。参考行业惯例，追回窗口建议限定在订单取消、全额退款、交付前退单，正常售后小额退款不追回，避免劳资争议（具体窗口需你和当地劳动法顾问确认）。
3. **毛利系数（可选开关，建议先回测再启用）**：
   `实发提成 = 回款基数 × 费率 × margin_coefficient`，其中 `margin_coefficient = 实际毛利率 / 基准毛利率`，限制区间 [0.5, 1.2]；或对超过最低限价的溢价部分设置 redline 分成比例。上线前用近 6 个月已成交订单在只读脚本中回测，确保员工总提成不大幅波动、公司提成费用率（提成/毛利）可控。
4. **零售 SPIFF（需业务决策）**：若门店零售（配件、小家电、维护服务）是战略业务，建议设小额即时激励（如零售毛利的 5–10% 或每单固定 $1–$5，随当月工资发），与项目单提成隔离；若零售仅作为引流/服务职能，则维持"只计团队业绩"，但建议在提成制度文档中明确说明，避免店员误以为系统漏算。

---

### 🟠 P1-7　门店目标制定粗放、新人保护不足、审批不对称

**现状与证据**

1. **默认值一刀切**：店员目标缺省 $3000（[target-rules.js#L16](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/target-rules.js#L16)），不区分门店客流、城市、淡旺季、新人/老员工（虽有 `assessment_mode=newcomer` 字段，但默认 `standard`，且需要人工配置）。
2. **门店目标被人头兜底**：`rollup` 门店目标 = 所有在职店员生效目标之和，而每个无记录店员都回退默认 $3000（[targets/service.js#L339-L346](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L339-L346)、[target-rules.js#L64-L89](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/target-rules.js#L64-L89)）。这意味着招聘越多门店目标越高，与门店真实商机容量、客流无关；新人入职首月即按全额 $3000 计入门店目标，可能直接拉低门店达成率并触发团队奖金池归零（见 P2-9）。
3. **审批不对称**：店长可直接创建/修改门店月度目标（[targets/routes.js#L124-L126](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/routes.js#L124-L126)），但改店员目标必须提交 admin 审批（[#L125](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/routes.js#L125)、[targets/service.js#L1102-L1137](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L1102-L1137)）。店长承担门店经营责任却不能及时为新人调目标，admin 成为瓶颈；反过来门店目标店长可自行调整，也存在月末调目标使自己考核达标的空间（虽然有审计日志）。
4. **考核只挂成交额**：问卷/漏斗目标（`new_lead_target`、`lead_to_prospect_target`、`prospect_deal_target` 等，迁移 [063](file:///d:/workspace/github/solar-setup/apps/backend/database/migrations/063_store_targets_funnel.sql)）目前默认 0 且不进入 PIP 评估（PIP 只用 `deal_amount`，[performance-service.js#L384-L397](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/performance-service.js#L384-L397)），过程指标与结果考核没有闭环。

**行业实践对照**

- 配额制定的主流方法是"**自上而下给方向 + 自下而上算容量**"：先用反向漏斗测算——门店/个人月均有效商机数 × 商机→赢单率 × 平均单额（或 线索量 × 线索→商机率 × 商机赢单率 × 客单价），再用销售产能、新人 ramp、季节性调整，最后与收入目标校准（Xactly、Selling Signals、B EYE、iCaroi Asbeck，见第八节）。
- 配额必须可解释、调整有书面流程并按生效日 prorate；不切实际的配额会同时推高离职率和预测注水（sandbagging）。
- 新人通常有 3–6 个月 ramp 曲线（如 50%/75%/100%），保护期内不适用末位淘汰式 PIP。

**修改建议**

1. **增加"目标测算器"（先做只读建议，不改变现有生效逻辑）**：在目标设置页基于本店近 6–12 个月真实数据计算并展示：
   - 月均新增有效线索、线索→商机转化率、商机→订单成交率、平均订单金额、平均装机 kW、退款率、季节性系数；
   - 反向漏斗建议门店目标区间 = 线索量 × 各级转化率 × 客单价；
   - 个人建议目标 = 其近 3–6 个月人均产能 × 改善系数；店长提交目标审批时可一键采用建议值并附测算快照（存入变更单 `proposed_json`），让 admin 审批有依据。
   - 这也顺便回答"$3000 到底合不合理"——**建议用系统自己的数据回测，而不是照搬行业数字**；如果需要，我可以先写只读统计脚本跑出各门店近 6 个月的实际分布。
2. **新人 ramp 自动化**：`assessment_mode='newcomer'` 时按 `newcomer_since` 月数自动套用可配置折算比例（建议默认第 1 月 50%、第 2 月 75%、第 3 月起 100%），折算后的金额作为个人目标与 rollup 计入值；保护期内 PIP 只生成 warning/辅导事件，不进入 recovery_ready。
3. **审批与锁定期对称化**：
   - 门店目标改动同样要求 admin 审批，或至少"目标月份一旦进入次月评估流程即锁定，当月改动需审批并保留版本"；
   - 店员目标给予店长分级授权：建议 ±10%（可配置）以内店长可直接调整并事后报备，超出区间或改考核模式/豁免才走 admin 审批，降低审批瓶颈。
4. **过程指标可选纳入考核**：与店长确认管理意图——若漏斗指标要考核，在 PIP 中改为"金额为主（权重如 70%）+ 过程指标门槛（如有效线索/转商机数，权重 30% 或作为入围条件）"；若暂不考核，在目标页明确标注"运营观察指标，不计入绩效案例"，避免误解。
5. **增加回款质量辅助 KPI**：目标页同时展示当月回款额、回款率、逾期应收（账龄），防止只冲签约额、忽视分期回款与坏账；回款率可作为提成释放（P1-6）和团队奖金池发放的附加门槛。

---

### 🟡 P1-8　"转化率"公式量纲错误，漏斗统计口径不统一

**现象与证据**

- 系统展示的 `conversion_rate = deal_weighted / new_customer_weighted × 100`（[targets/service.js#L206-L208](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L206-L208)），其中分子 `deal_weighted` 是装机 kW 折算当量或"当量金额"（[#L181-L203](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L181-L203)），分母是**新增客户数**（[#L130](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L130)）。当量除以客户数得到的是"客均当量"，不是百分比转化率。
- 三个漏斗计数查询（新增线索、转商机、商机成交）**没有个人归属过滤**，而同一函数内成交额有个人过滤（[#L211-L229](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L211-L229) 对比 [#L236](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L236)），个人目标页混用会出错。
- 时间字段有四套：线索创建 `created_at`、转商机 `qualified_at`、赢单 `won_at`、订单成交 `COALESCE(confirmed_at, created_at)`，报表按事件月统计但没有统一事件字典；`leads.converted_at` 实际在赢单时才写（P1-5），容易误用。

**修改建议**

1. 把指标拆正：
   - 线索→商机率 = 当月（或同期群）转商机数 / 合格线索数；
   - 商机赢单率 = 当月赢单成交商机数 / 当月关闭商机数（或月初活跃商机存量，口径需固定并在页面注明）；
   - 现有 `deal_weighted / new_customer_count` 改名为"客均成交当量（kW/客户 或 当量$/客户）"，不得再以"转化率%"展示。
2. 所有漏斗查询补齐个人维度过滤（按 `leads.owner_user_id`、`prospects.owner_user_id`）。
3. 在 [targetMeta.js](file:///d:/workspace/github/solar-setup/apps/frontend/src/views/targets/targetMeta.js) 与后端指标字典中固化每个指标的：事件时间字段、归属字段、是否扣退款、门店/个人口径、计算公式，前后端共用一份元数据，避免再次口径漂移。
4. 跨月转化（如 10 月线索 12 月成交）的同期群分析（cohort）建议作为二期报表，一期先保证"事件月"口径正确并在页面注明。

---

### 🟡 P2-9　团队奖金池：100% 门槛悬崖 + 人均平分

**现状**：[targets/service.js#L391-L402](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L391-L402)、门槛判定 [#L444-L446](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L444-L446) 与 [#L622-L623](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L622-L623)。

**问题**

- **悬崖效应**：门店达成 99.9% 时团队池为 0，达成 100% 时全员获得完整 1% 池子。临界点附近激励极不平滑，且容易诱发月末压单/改单/提前确认。
- **平均主义**：池子除以在职店员人数平分，与个人贡献（成交额、漏斗过程、回款）脱钩，高绩效店员补贴低绩效店员，长期看惩罚先进。
- 成员数按"当前在职"统计，月中入职/离职、当月在岗天数没有 prorate。

**建议**

1. 改悬崖为分段线性：例如达成率 <80% 不发；80%–100% 按 `实际达成率` 线性释放（池子×达成率，或 80% 起按比例）；≥100% 全额；可设 120% 封顶加速。具体曲线由管理层定，规则引擎可配置。
2. 池内分配与个人贡献挂钩：建议 70% 按个人业绩占比、30% 按过程/协作分（或先按个人提成比例分配），保留一小部分（如 10–20%）作为店长调节的协作奖金并要求备注。
3. 月中入离职按在岗天数/生效目标折算（与新人 ramp、豁免月逻辑复用同一套 prorate 工具）。
4. 团队池与个人提成、店长提成的**总费用率**建议设监控看板（总销售激励/总成交毛利），避免多套机制叠加后激励成本失控。

---

### 🟡 P2-10　跨月退款不追溯，已考核绩效不回滚

**现状**：个人/门店成交额的退款子查询要求订单本身也在本月确认窗口内（[targets/service.js#L243-L248](file:///d:/workspace/github/solar-setup/apps/backend/src/targets/service.js#L243-L248)）。一张 11 月确认并已用于 11 月 PIP 评估的订单，若在次年 1 月全额退款：

- 不影响 11 月已生成的绩效案例（评估幂等，不重跑历史月）；
- 1 月的实际成交额也不会扣减这笔退款（因为订单确认月不在 1 月）。

**影响**：退货/退款集中发生在交付后 1–3 个月（光伏行业常见于安装验收纠纷），可能让已关闭的 warning 案例被错误关闭、或让被评为达标/奖励的月份事后看并不成立。

**建议**

1. 业绩口径增加"退款发生月冲减"视图：当月成交额 = 当月确认订单额 − **当月完成的退款额（不限制原订单月份）**；与现有"订单月口径"并存，分别用于目标考核（订单月）与退款质量监控（退款月）。
2. 对已考核月份发生的大额退款（建议阈值：单笔或当月累计超过该月目标 20%），生成绩效调整事件，在次月评估时追补计数或重开案例；规则与阈值可配置，避免小额退款频繁扰动。
3. 提成侧的 clawback（P1-6）与本项共用退款事件，一次设计两处生效。

---

### 🟡 P2-11　一店多店长时店长提成快照重复

**现状**：`settleManagerForStore` 选出该店所有 `role='store_manager' AND status='active'` 的用户，**每人按门店当月收款全额生成一份 2.5% 快照**：[prospect-commission-service.js#L436-L493](file:///d:/workspace/github/solar-setup/apps/backend/src/project/prospect-commission-service.js#L436-L493)。文档已将"多店长"列为已知限制。

**建议**：明确门店店长编制（建议一店一店长，副店长/店长助理不享门店收款提成或享分摊比例）；若确需多店长，增加 `manager_share_pct` 分摊字段，快照按比例生成且全店合计不超过 2.5%。

---

### 🟢 P2-12　状态机宽松与文档漂移

1. **商机状态机**：`PATCH /prospects/:id` 对 status 主要做枚举校验，缺少合法跃迁约束、阶段必填字段与阶段停留时长。建议结合 P0-3 统一成交事实时一并收敛为：`in_progress → qualified_solution（已报价）→ negotiation → won/lost/hold`，每次跃迁写 `stage_events`（或复用现有跟进记录），为过程指标和停滞预警提供数据。
2. **文档与实现漂移**：
   - [COMMISSION_V2_DESIGN.md](file:///d:/workspace/github/solar-setup/docs/commission/COMMISSION_V2_DESIGN.md) 仍描述"一个商机可对应 N 张零售订单"，而 119 规则与 [sales-rules.js#L165-L168](file:///d:/workspace/github/solar-setup/apps/backend/src/project/sales-rules.js#L165-L168) 已将零售与商机完全脱钩、项目单一单一商机（[sales/service.js#L424-L430](file:///d:/workspace/github/solar-setup/apps/backend/src/sales/service.js#L424-L430)）。建议在确定 V1/V2 取舍后统一更新文档，避免后续开发误读。
   - 线索 `converted` 旧状态在代码注释、迁移与前端筛选中仍有残留语义，建议在 P1-5 改造时清理。
3. **商机停滞预警（行业常见、系统目前缺失）**：基于 `expected_close_date` 与最近跟进时间，对"超预计成交日未赢单""N 天无跟进"的商机自动提醒 owner 与店长，可作为定时任务的低成本增量（现有 `scheduled-jobs.js` 框架可直接挂载）。

---

## 六、建议的目标业务流程（To-Be 概要）

```
线索录入 ──► 分配/认领 ──► 跟进(联系/合格)
                          │  完整度+问卷(可先简后补)
                          ▼
                       商机 in_progress（owner=线索负责人，转化人仅审计）
                          │  报价/方案 ──► quoted
                          │  谈判 ──────► negotiation
                          ▼
                 报价审批通过 ──► 转销售单（订单归属 sales_user_id 继承商机 owner）
                          │
                 店长确认订单 = 【唯一成交事件】
                          ├─ 自动赢单（won_at=确认月，won_amount=订单额）
                          ├─ 目标/漏斗成交按订单确认月记账
                          └─ 提成按回款里程碑释放（定金/交付/全款），退款 clawback
                          │
                       收款/交付 ──► 回款率与账龄进入经营看板
                          │
   月度：目标达成（金额为主+过程指标）→ 团队池分段释放+按贡献分配
        绩效 PIP（新人 ramp/豁免/退款追溯）→ 账单唯一口径（V1 或 V2，不得双算）
```

**统一归因原则（全系统一个口径）**

| 对象 | 归属字段/规则 |
|---|---|
| 线索 | `leads.owner_user_id`（负责人）；贡献人可选记录 |
| 商机 | `prospects.owner_user_id` |
| 项目订单业绩 | `COALESCE(prospects.owner_user_id, projects.sales_user_id, sales_orders.sales_user_id, created_by)` |
| 零售订单业绩 | `sales_orders.created_by`（门店团队口径） |
| 提成 | 项目单按商机 owner + 线索贡献人；店长按门店回款；代操作费单列 |
| 目标/PIP | 与业绩归属同一字段；个人只看本人，门店看全店 |

---

## 七、落地路线图建议（遵循最小改动与分支规范）

> 按你的分支规矩：所有代码改动先在 **dev** 分支进行、测试通过后再合并 uat 部署 UAT 验证，最后由你明确指令才上 main/生产。以下仅为建议排期，**本次未改任何代码**，等你拍板后我再按"修复文档→变更清单→最小改动→自查→测试用例"的流程逐项实施。

### 第一阶段：止血与对账（1–2 天，几乎不改业务逻辑）

1. 月度账单取消 V1+V2 加总"合计"，改为分段展示 + 双口径警示文案（前后端各一处模板）。
2. 给 V2 `runMonth` 与账单任务加配置开关：确认财务口径前，账单只发 V1 + 店长快照（或暂停账单邮件，仅 admin 发对账摘要）。
3. 编写只读对账脚本：V1 vs V2 同订单/商机基数与提成差异、历史月份账单重复金额估算，输出 CSV 供财务核查。
4. 财务确认：过去是否按 V2 或账单合计实际付款（决定是否需要追溯调整）。

### 第二阶段：口径统一（1–2 周）

5. 成交事实统一：订单确认自动赢单 + 手动赢单软校验 + "已赢单未下单/已下单未赢单"异常清单。
6. 业绩归因统一：`sales_orders` 加 `sales_user_id/operated_by`，迁移回填，目标/看板/提成查询切换；补齐漏斗查询个人过滤。
7. 线索侧门收敛：下线"转为客户"或改造为快速转商机；线索"已转商机"派生标签；转化贡献人语义修正。
8. 修正"转化率"公式与指标字典（前后端）。

### 第三阶段：激励与目标科学性（2–4 周，需业务决策参数）

9. 提成里程碑释放 + 部分 clawback + 账单抵扣展示（默认 100% 全款，兼容现状）。
10. 团队池分段释放 + 按贡献分配 + 在岗 prorate。
11. 目标测算器（只读建议）+ 新人 ramp 自动化 + 审批对称/分级授权。
12. 跨月退款冲减与绩效调整事件；一店多店长分摊。

### 第四阶段：精细化（排期）

13. 毛利系数/redline 分成回测后启用；零售 SPIFF；商机状态机收敛与停滞预警；文档更新。

### 验收与测试要点（实施时执行）

- **角色场景**：店员（本人线索/商机/目标/账单可见性）、店长（代转单归因、审批、门店目标、PIP）、财务（收款/退款/提成发放/对账）、admin（规则、审批、跑批）。
- **边界**：无商机项目单、零售单、店长自做单、同人 owner=converter、月中入职/离职、新人/豁免月、跨月退款、部分退款、多店长、取消单重开。
- **数据安全**：所有迁移先 SELECT 核对、可回滚；历史月份提成规则与已生成结算单不被重算覆盖（V2 版本化、V1 幂等保持不变）。
- **前端**：所有页面与弹窗分别用 PC 与手机视口检查布局。

---

## 八、行业实践参考资料

1. SurgePV，《Solar Sales Commission: Plans, Splits & Pay Timing》——按瓦/按合同额/超底价三种基数与定义要点：<https://www.surgepv.com/blog/solar-sales-commission-guide>
2. SeQuifi，《What is the best commission structure for solar sales reps?》——closer/setter 每瓦佣金区间：<https://sequifi.com/blog/solar-sales-commission-structure>
3. Scout Data，《Solar Sales Commission Structures Explained》——redline 分成与 draw/追回机制：<https://scoutdata.com/guides/commission-structures-for-solar-reps>
4. Commit，《Commission on Sales: Pay on Signature, Invoice or Cash?》——不同触发时点的坏账暴露对比，现金到账制适合长账期/分期：<https://commitapp.io/blog/commission-on-sales-when-to-pay-before-or-after-vat-refunds/>
5. IncentX，《Sales Commission Clawback Policy: Sample Clause and Models》——退款/提前终止/违规的追回窗口与模型：<https://incentx.com/blog/commission-clawback-clauses/>
6. Xactly，《How to Set Sales Quotas Your Reps Will Hit》——自下而上：区域价值→产能→个人配额，prorate 与生效流程：<https://www.xactlycorp.com/blog/slaes-planning/how-to-set-sales-quotas>
7. Selling Signals，《Quota Planning: How to Set Fair Sales Quotas》——收入目标分解、销售产能与归属团队口径：<https://sellingsignals.com/quota-planning/>
8. B EYE，《Territory and Quota Planning: Complete Guide 2026》——自上而下与自下而上结合，避免配额脱离区域潜力：<https://b-eye.com/blog/territory-quota-planning/>
9. iCaroi Asbeck，《Sales quota planning: how to calculate quota per rep》——反向漏斗产能公式（商机数×赢单率×平均单额）：<https://icaroiasbeck.com/en/conteudos/metas-de-vendas/>

> 说明：外部佣金率/转化率仅作设计参照，柬埔寨本地市场的合理数值应优先使用系统内各门店近 6–12 个月真实数据回测确定（报告 P1-7 建议的测算器/只读脚本）。

---

## 九、需要你拍板的决策清单（明早可直接逐条回复）

1. **发放口径**：V1 与 V2 哪一套作为唯一发放台账？月度账单"合计"是否立即停用加总？
2. **历史风险**：财务过去是否曾按 V2 结算单或邮件合计实际付款？是否需要我先出只读对账脚本/数据核查 SQL？
3. **成交事实**：是否同意"订单确认=自动赢单"，手动赢单仅作无订单/线下成交的审批例外？
4. **业绩归因**：是否同意项目单业绩统一归商机 owner（`sales_user_id` 继承），代操作只记审计/可选代操作费？
5. **侧门入口**：旧"转为客户"按钮下线，还是保留为"快速转商机（问卷后补、不得直接赢单）"？
6. **提成节奏**：是否做里程碑释放（如 30%/30%/40%）与退款 clawback？比例与追回窗口你希望怎么定（需结合当地劳动法）？
7. **零售提成**：零售单是否设个人 SPIFF，还是维持只计团队？
8. **目标参数**：$3000 默认值是否符合柬埔寨门店实际？是否要我先跑一版各门店历史产能数据再定新人 ramp 比例（建议 50%/75%/100%）？
9. **审批授权**：店长可直接调整店员目标的区间（建议 ±10%）与门店目标是否也纳入 admin 审批/月度锁定？
10. **团队池**：是否同意改 80% 起线性释放 + 按个人贡献分配？
11. **多店长**：是否一店一店长；若保留多店长，分成比例如何定？
12. **实施顺序**：是否按第七节四阶段推进？第一阶段（账单止血 + 对账脚本）是否授权我在 dev 分支立即开始？

---

*本报告基于 2026-12-26 的 dev 分支代码状态；如后续代码已变更，以最新代码行号为准。*
