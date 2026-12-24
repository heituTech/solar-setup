'use strict';

// 路由汇总：每个业务域自行提供 mount(router, app)，
// 域与域之间只通过 service 协作，便于将来按域拆分服务。
// auth 中间件统一走 app.auth（由 app.js 初始化，复用 service-kit 的 createAuthMiddleware）。
module.exports = (app) => {
  const { router } = app;
  require('../src/common/routes').mount(router, app);
  require('../src/auth/routes').mount(router, app);
  require('../src/master/routes').mount(router, app);
  require('../src/pdm/routes').mount(router, app);
  require('../src/supplier/routes').mount(router, app);
  require('../src/project/routes').mount(router, app);
  require('../src/targets/routes').mount(router, app);
  require('../src/approvals/routes').mount(router, app);
  require('../src/sales/routes').mount(router, app);
  require('../src/promotions/routes').mount(router, app);
  require('../src/procurement/routes').mount(router, app);
  require('../src/procurement-cost/routes').mount(router, app);
  require('../src/sales-pricing/routes').mount(router, app);
  require('../src/order-simulator/routes').mount(router, app);
  require('../src/inventory/routes').mount(router, app);
  require('../src/finance/routes').mount(router, app);
  require('../src/aftersales/routes').mount(router, app);
  require('../src/notification/routes').mount(router, app);
  require('../src/agent/routes').mount(router, app);
  require('../src/orgchart/routes').mount(router, app);
};
