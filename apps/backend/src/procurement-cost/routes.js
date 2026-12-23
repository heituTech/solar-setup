'use strict';

const { roles } = require('../common/auth');
const service = require('./service');

const BASE = '/pv/api/erp/procurement/cost-prices';
const guard = roles('admin', 'procurement_specialist');

function bodyOf(ctx) {
  return (ctx.request && ctx.request.body && typeof ctx.request.body === 'object') ? ctx.request.body : {};
}

function queryOf(ctx) {
  return (ctx.query && typeof ctx.query === 'object') ? ctx.query : {};
}

function mount(router, app) {
  router.get(BASE, app.auth, guard, async (ctx) => {
    ctx.body = await service.listCostPrices(ctx.app.db, queryOf(ctx));
  });
  router.get(`${BASE}/:productId`, app.auth, guard, async (ctx) => {
    ctx.body = await service.getCostPrice(ctx.app.db, ctx.params.productId);
  });
  router.put(`${BASE}/:productId`, app.auth, guard, async (ctx) => {
    ctx.body = await service.updateCostPrice(ctx.app.db, ctx.params.productId, bodyOf(ctx), ctx.state.user);
  });
}

module.exports = { mount };
