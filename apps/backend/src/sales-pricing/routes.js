'use strict';

const service = require('./service');
const quoteService = require('./quote-service');
const notificationEvents = require('../notification/events');

const BASE = '/pv/api/erp/sales/product-pricing';
const QUOTE_BASE = '/pv/api/erp/sales/pricing';
// 销售定价模块（含配置查询/编辑与统一报价 HTTP 试算入口）硬编码仅系统管理员可访问，
// 不接受 role_permissions 覆盖，避免权限页误授权。
// 后端订单/报价事务仍可直接复用 quote-service，不受此 HTTP 路由角色限制。
async function adminOnly(ctx, next) {
  if (ctx.state.user?.role !== 'admin') {
    const error = new Error('forbidden');
    error.status = 403;
    throw error;
  }
  await next();
}
adminOnly.__isAuth = true;
adminOnly.__defaultRoles = ['admin'];

function bodyOf(ctx) {
  return (ctx.request && ctx.request.body && typeof ctx.request.body === 'object') ? ctx.request.body : {};
}

function queryOf(ctx) {
  return (ctx.query && typeof ctx.query === 'object') ? ctx.query : {};
}

function mount(router, app) {
  router.post(`${QUOTE_BASE}/quote`, app.auth, adminOnly, async (ctx) => {
    ctx.body = await quoteService.quoteCart(ctx.app.db, bodyOf(ctx), ctx.state.user);
  });
  router.get(BASE, app.auth, adminOnly, async (ctx) => {
    ctx.body = await service.listPricing(ctx.app.db, queryOf(ctx));
  });
  // 门店零售分标签默认毛利率（可维护）；静态路径必须在 /:productId 之前注册
  router.get(`${BASE}/margin-defaults`, app.auth, adminOnly, async (ctx) => {
    ctx.body = await service.getMarginDefaultRules(ctx.app.db);
  });
  router.put(`${BASE}/margin-defaults`, app.auth, adminOnly, async (ctx) => {
    ctx.body = await service.updateMarginDefaultRules(ctx.app.db, bodyOf(ctx), ctx.state.user);
  });
  // 项目订单全局默认毛利率（可在系统设置维护）；静态路径必须在 /:productId 之前注册
  router.get(`${BASE}/project-margin-default`, app.auth, adminOnly, async (ctx) => {
    ctx.body = await service.getProjectMarginDefaultRule(ctx.app.db);
  });
  router.put(`${BASE}/project-margin-default`, app.auth, adminOnly, async (ctx) => {
    ctx.body = await service.updateProjectMarginDefaultRule(ctx.app.db, bodyOf(ctx), ctx.state.user);
  });
  router.get(`${BASE}/:productId`, app.auth, adminOnly, async (ctx) => {
    ctx.body = await service.getPricing(ctx.app.db, ctx.params.productId);
  });
  router.put(`${BASE}/:productId`, app.auth, adminOnly, async (ctx) => {
    const result = await service.updatePricing(ctx.app.db, ctx.params.productId, bodyOf(ctx), ctx.state.user);
    if (result.price_changed) {
      await notificationEvents.notifyProductPriceChanged(ctx.app, {
        product: result,
        oldPrice: result.previous_sale_price,
        newPrice: result.sale_price,
        operator: ctx.state.user,
      });
    }
    ctx.body = result;
  });
}

module.exports = { mount };
