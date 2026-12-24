-- 员工信息管理（前端组织架构页 /org-chart）已下线：
-- 员工所属门店与工程师/队长的跨店服务门店统一在「账号管理」维护。
-- 清理其页面权限目录残留与角色覆盖；org-chart 模块下的看板/Review/组织接口（api:*）保留不动。
DELETE FROM role_permissions WHERE permission_code = 'page:org-chart';
DELETE FROM permissions WHERE code = 'page:org-chart';
