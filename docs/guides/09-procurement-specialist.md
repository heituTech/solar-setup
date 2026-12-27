# 采购专员使用指南（procurement_specialist）

> 适用角色：`procurement_specialist`（采购专员）。你负责经销商报价的录入、对比、审批流转，以及成本价与采购业务属性维护。
> 业务口径以 [../BUSINESS_MANUAL.md](../BUSINESS_MANUAL.md) 第 7.3 节与采购专项文档（[权限矩阵](../procurement/ROLE_PERMISSION_MATRIX.md)、[接口说明](../procurement/API.md)）为准。

## 1. 登录后你的菜单

- 经销商报价（`/procurement/quotes`）
- 报价对比（`/procurement/compare`）
- 报价审批（`/procurement/approvals`）
- 成本价管理（`/procurement/cost-prices`）
- 采购业务属性（`/procurement/product-attributes`）
- 消息中心

以上页面与接口对 `admin` 与 `procurement_specialist` 开放（后端 `guard = roles('admin','procurement_specialist')`，见 `apps/backend/src/procurement/routes.js`、`procurement-cost/routes.js`）。

## 2. 经销商报价工作流

接口前缀：`/pv/api/erp/procurement`，标准状态流转（以页面按钮与 [../procurement/API.md](../procurement/API.md) 为准）：

1. **新建/录入报价**：`POST /quotes`（支持幂等键 `Idempotency-Key`，重复提交不会产生重复单）；可录入经销商、产品、价格、账期、有效期等字段，字段与状态以 [../procurement/API.md](../procurement/API.md) 和页面为准。
2. **提交**：`POST /quotes/:id/submit` 进入审批流；提交后如需修改可在审批前 `withdraw` 撤回。
3. **审批**：在「报价审批」Tab 或 `POST /quotes/:id/approve | /reject` 处理；驳回需填写原因。报价支持 `transfer` 转交其他采购/管理员处理。
4. **对比与导出**：`POST /quotes/compare` 按产品/供应商比较价格、交期、账期；`/quotes/compare/export` 导出对比结果。
5. **变更追溯**：`GET /change-logs` 查看报价字段级变更记录；删除报价走 `DELETE /quotes/:id`（受状态与权限约束）。

## 3. 成本价管理

- 页面「成本价管理」：按产品维护采购成本（`PUT /procurement/cost-prices/:productId`），列表/详情支持筛选。
- 成本价是销售毛利分析与最低限价的基础数据（产品表已有 `cost_price/gross_margin` 字段），修改会影响后续促销与毛利参考，请核对供应商正式报价单后再保存。
- 所有更新记录操作人与时间。

## 4. 采购业务属性

- 「采购业务属性」按产品维护采购侧字段（如采购分类、起订量、采购周期、供应商型号等，以表单为准）：`GET/PUT /procurement/product-attributes/:productId`。
- 这些属性用于报价对比、采购计划与库存补货判断。

## 5. 与供应商门户的边界（重要）

| 事项 | 采购专员 | admin | 供应商账号 |
| --- | --- | --- | --- |
| 经销商报价录入/对比/审批流转 | ✅ | ✅ | — |
| 成本价、采购属性维护 | ✅ | ✅ | — |
| 供应商主数据、供货价最终审批 | — | ✅ | 提交/改价申请 |
| 供应商维护自己的产品与报价 | — | — | ✅（本供应商，改价需 admin 审批） |

供应商在「供应商产品」中提交的价格变更会进入 `supplier-price-requests`，**只有 admin 能审批/驳回**（`supplier/routes.js`）；如业务需要采购专员参与审核，需由 admin 在权限/审批流配置中调整（当前代码未开放）。

## 6. 常见问题

| 现象 | 处理 |
| --- | --- |
| 重复提交产生两单 | 新建时使用页面正常提交（带幂等键）；已产生的重复草稿可删除或撤回 |
| 报价无法修改 | 已提交/审批中的单据先 `withdraw` 撤回，或联系当前审批人驳回 |
| 看不到供应商提交的新价格 | 供应商价格审批是 admin 菜单「供货价审批」，请联系 admin 处理 |
| 成本价保存后销售侧没变 | 销售定价/促销取价有自己的生效规则与缓存，核对产品与门店后联系 admin 排查 |

## 7. 延伸阅读

- 采购接口与报价流转：[../procurement/API.md](../procurement/API.md)
- 采购权限矩阵：[../procurement/ROLE_PERMISSION_MATRIX.md](../procurement/ROLE_PERMISSION_MATRIX.md)
- 采购数据库表结构：[../procurement/DATABASE_SCHEMA.md](../procurement/DATABASE_SCHEMA.md)
- 供应商账号操作：[10-supplier.md](./10-supplier.md)
