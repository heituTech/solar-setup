# 采购管理模块角色权限矩阵

## 1. 角色定义

| 角色代码 | 角色名称 | 说明 |
| --- | --- | --- |
| admin | 管理员 | 系统管理员，拥有全部菜单与接口权限，可执行任意审批节点、撤回/转办/终审 |
| procurement_specialist | 采购专员 | 采购模块专属角色，可维护报价、发起/处理一级审批、转办、对比与导出 |
| 其他角色（store_manager/store_clerk/finance/warehouse/engineer/supplier 等） | — | 无采购模块菜单、页面、接口权限（403） |

角色已加入后端 `ROLES` 与前端角色下拉；种子账号示例：`buyer / buyer123`（角色 `procurement_specialist`）。

## 2. 菜单与页面权限

一级菜单「采购管理」下包含三个二级菜单，均受页面权限 `page:procurement` 控制：

| 一级菜单 | 二级菜单 | 路由 | 页面权限 | 允许角色 |
| --- | --- | --- | --- | --- |
| 采购管理 | 经销商报价 | `/procurement/quotes` | `page:procurement` | admin、procurement_specialist |
| 采购管理 | 报价对比 | `/procurement/compare` | `page:procurement` | admin、procurement_specialist |
| 采购管理 | 报价审批 | `/procurement/approvals` | `page:procurement` | admin、procurement_specialist |

权限目录配置：`apps/backend/src/common/permissions.js` 中 `page:procurement`（module=`procurement`，默认角色 `procurement_specialist`，管理员天然拥有全部权限）。后端启动时自动同步权限目录到数据库。

## 3. 接口权限

所有 `/pv/api/erp/procurement/*` 接口统一经过 `app.auth` + `roles('admin', 'procurement_specialist')` 鉴权：

| 接口 | 方法 | admin | procurement_specialist | 其他角色 |
| --- | --- | --- | --- | --- |
| `/options` | GET | ✅ | ✅ | 403 |
| `/quotes` | GET | ✅ | ✅ | 403 |
| `/quotes` | POST | ✅ | ✅ | 403 |
| `/quotes/:id` | GET | ✅ | ✅ | 403 |
| `/quotes/:id` | PATCH | ✅ | ✅ | 403 |
| `/quotes/:id` | DELETE | ✅ | ✅ | 403 |
| `/quotes/:id/submit` | POST | ✅ | ✅ | 403 |
| `/quotes/:id/withdraw` | POST | ✅（任意报价） | ✅（仅本人创建的报价） | 403 |
| `/quotes/:id/approve` | POST | ✅（任意节点） | ✅（仅采购专员节点且为指定处理人或未指定） | 403 |
| `/quotes/:id/reject` | POST | ✅（任意节点） | ✅（仅采购专员节点且为指定处理人或未指定） | 403 |
| `/quotes/:id/transfer` | POST | ✅（同角色目标） | ✅（仅可处理节点且目标为同角色） | 403 |
| `/quotes/compare` | POST | ✅ | ✅ | 403 |
| `/quotes/compare/export` | POST | ✅ | ✅ | 403 |
| `/approvals` | GET | ✅ | ✅ | 403 |
| `/change-logs` | GET | ✅ | ✅ | 403 |

## 4. 审批节点权限

| 审批层级 | 节点名称 | 审批角色 | 可处理人 |
| --- | --- | --- | --- |
| 1 | 采购专员复核 | procurement_specialist | 未转办时：任意采购专员；转办后：指定采购专员；管理员可作为兜底处理 |
| 2 | 管理员终审 | admin | 未转办时：任意管理员；转办后：指定管理员（管理员可兜底） |

## 5. 角色管理入口

管理员可在「系统管理 → 账号管理」中创建/分配 `采购专员` 角色账号；在「系统管理 → 权限管理」中可查看/调整 `采购管理` 模块页面与接口权限矩阵。
