# 采购管理模块测试报告

## 1. 测试范围

- 单元测试：`apps/backend/test/procurement/logic.test.js`
- 路由测试：`apps/backend/test/procurement/routes.test.js`
- 集成测试：`apps/backend/test/procurement/service.test.js`（真实 MySQL 测试库 `solar_erp_procurement_test`，全量迁移建表）
- 前端构建验证：`npm run build`（Vite）
- 生产/本地接口冒烟：健康检查、鉴权、主流程接口

## 2. 测试环境与执行方式

- Node.js v25.2.1（内置 `node:test` 与 `--experimental-test-coverage`）
- MySQL 8.0.29（测试库自动重建并执行全部迁移）
- 执行命令（项目根目录）：

```bash
npm test
# 等价于
node --test --experimental-test-coverage \
  --test-coverage-include="apps/backend/src/procurement/*.js" \
  --test-coverage-lines=85 --test-coverage-branches=85 --test-coverage-functions=85 \
  apps/backend/test/procurement/logic.test.js \
  apps/backend/test/procurement/routes.test.js \
  apps/backend/test/procurement/service.test.js
```

集成测试会连接本机 MySQL 并按 `.env` 配置自动创建/迁移 `solar_erp_procurement_test`（可通过环境变量 `PROCUREMENT_TEST_DB` 修改库名）。

## 3. 测试结果汇总

| 指标 | 结果 | 阈值 | 结论 |
| --- | --- | --- | --- |
| 测试用例数 | 24 | — | 全部通过 |
| 语句/行覆盖率 | 99.72% | ≥85% | 通过 |
| 分支覆盖率 | 86.14% | ≥85% | 通过 |
| 函数覆盖率 | 99.21% | ≥85% | 通过 |
| 前端生产构建 | 成功 | — | 通过 |

> 覆盖率统计范围：`apps/backend/src/procurement/logic.js`、`service.js`、`routes.js`。

## 4. 覆盖的核心场景

### 4.1 单元测试（纯逻辑）
- 金额/费率取整、日期解析
- 自动售价计算与毛利率优先级：单品毛利率 > 报价毛利率 > 默认 30%
- 无效报价判定全部规则：状态无效、报价 ≤0、供应商缺失/停用、产品缺失/停用、尚未生效、已过期
- 统一过滤口径（JS 函数与 SQL 片段一致）
- 快照差异 `diffSnapshots`
- 报价对比差异字段自动识别、每行高亮、最低报价/最低售价/最高毛利/最快交期
- 双分页游标编解码
- CSV 转义、BOM、公式注入防护

### 4.2 集成测试（真实 MySQL）
- 创建报价：字段校验（供应商/产品/价格/日期/整数/文本长度/毛利区间）、售价自动计算、默认有效期、幂等创建与幂等冲突
- 编辑报价：乐观锁版本冲突、非草稿/驳回不可编辑、售价重算、保留原报价毛利率基准、变更日志 diff
- 删除报价：乐观锁、状态限制、级联删除审批、幂等重放
- 列表查询：关键字/供应商/品类/品牌/型号/状态/币种/创建人/创建时间/生效日期/价格区间/毛利区间筛选
- 多维度聚合 summary：按状态/供应商/品类分组统计与整体最值/均值
- 双分页：偏移分页 + 游标分页（无重复、末页无游标、非法游标 400）
- 无效报价统一过滤：默认剔除，`include_invalid=1` 返回并标注原因
- 报价对比：选中/全量、差异字段与高亮、无效报价剔除并返回 excluded、单条对比无差异、空选中报错
- 导出：选中/全量文件名与 CSV 内容、BOM、含无效报价时 excluded_count
- 多级审批：提交创建两级节点、提交幂等重放不重复创建/不重复通知、一级审批后激活二级、二级终审通过、无权限 403、版本冲突、重复审批状态冲突
- 转办：仅同角色、不能转给自己、无效目标、转办后新节点指定处理人、原处理人失去处理权限、管理员终审转办
- 驳回：驳回后状态与节点状态、通知创建人、驳回后可重新提交进入新一轮
- 撤回：仅创建人或管理员、版本冲突、撤回后节点置撤回、不可重复撤回
- 变更快照日志与通知：日志字段 diff/通知渠道、通知记录写入 notifications 表、通知异常不影响业务事务
- 元数据与权限辅助：主数据供应商（含停用状态）/产品毛利率/审批人过滤、`canActOnApproval` 各分支

### 4.3 路由测试
- 15 个采购路由全部注册
- 每个路由均挂载 `app.auth` 与 `roles('admin', 'procurement_specialist')`
- `/quotes/compare`、`/quotes/compare/export` 优先于 `/quotes/:id` 注册
- 所有 handler 参数解析、幂等键/请求 ID 提取、导出响应头、详情 `can_act` 注解、非法 ID 404

### 4.4 前端构建
- `apps/frontend/src/views/procurement/ProcurementView.vue` 及菜单、路由、多语言、角色标签编译通过，生成 `ProcurementView` 独立 chunk。

### 4.5 浏览器端验证
Chromium 浏览器实际访问本地前端（Vite）验证通过：admin 登录后可见一级菜单「采购管理」及三个二级菜单；`/erp/procurement/quotes` 页面标题、筛选栏、汇总卡片、表格完整渲染；「新增报价」弹窗打开且供应商/产品下拉已加载；切换「报价对比」并执行「全量对比」正常返回结果区域，控制台无 JS 错误。

### 4.6 真实接口冒烟测试
使用本地后端 + MySQL 执行采购模块 HTTP 冒烟，**19 项全部通过**：
- admin / 采购专员 / 店长登录与角色隔离
- 管理员创建采购专员账号
- 采购专员可访问 `/procurement/options`，店长访问返回 403
- 采购专员访问管理员专属 `/auth/users` 返回 403
- 创建报价（201）与幂等重放返回同一报价
- 报价列表与游标分页
- 提交审批 → 采购专员一级审批 → 管理员二级终审通过
- 待办审批列表与 `can_act` 标记
- 选中报价对比与 CSV 导出响应头/内容
- 变更快照日志查询
- 非可编辑状态下 PATCH 返回 409

## 5. 已知说明

- 集成测试依赖本机 MySQL 服务；执行前需启动项目本地 MySQL（`npm run db:start`）。
- 测试仅清理自身创建的测试库数据，不触碰开发/生产数据库。
