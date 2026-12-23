'use strict';

const { roles } = require('../common/auth');
const service = require('./service');

const BASE = '/pv/api/erp/sales/product-pricing';
const guard = roles('admin', 'store_manager');

function bodyOf(ctx) {
  return (ctx.request && ctx.request.body && typeof ctx.request.body === 'object') ? ctx.request.body : {};
}

function queryOf(ctx) {
  return (ctx.query && typeof ctx.query === 'object') ? ctx.query : {};
}

function mount(router, app) {
  router.get(BASE, app.auth, guard, async (ctx) => {
    ctx.body = await service.listPricing(ctx.app.db, queryOf(ctx));
  });
  router.get(`${BASE}/:productId`, app.auth, guard, async (ctx) => {
    ctx.body = await service.getPricing(ctx.app.db, ctx.params.productId);
  });
  router.put(`${BASE}/:productId`, app.auth, guard, async (ctx) => {
    ctx.body = await service.updatePricing(ctx.app.db, ctx.params.productId, bodyOf(ctx), ctx.state.user);
  });
}

module.exports = { mount };
