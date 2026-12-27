'use strict';

const { roles } = require('../common/auth');
const service = require('./service');
const quoteService = require('./quote-service');
const notificationEvents = require('../notification/events');

const BASE = '/pv/api/erp/sales/product-pricing';
const QUOTE_BASE = '/pv/api/erp/sales/pricing';
const guard = roles('admin', 'store_manager');
const salesTeam = roles('admin', 'store_manager', 'store_clerk');

function bodyOf(ctx) {
  return (ctx.request && ctx.request.body && typeof ctx.request.body === 'object') ? ctx.request.body : {};
}

function queryOf(ctx) {
  return (ctx.query && typeof ctx.query === 'object') ? ctx.query : {};
}

function mount(router, app) {
  router.post(`${QUOTE_BASE}/quote`, app.auth, salesTeam, async (ctx) => {
    ctx.body = await quoteService.quoteCart(ctx.app.db, bodyOf(ctx), ctx.state.user);
  });
  router.get(BASE, app.auth, guard, async (ctx) => {
    ctx.body = await service.listPricing(ctx.app.db, queryOf(ctx));
  });
  router.get(`${BASE}/:productId`, app.auth, guard, async (ctx) => {
    ctx.body = await service.getPricing(ctx.app.db, ctx.params.productId);
  });
  router.put(`${BASE}/:productId`, app.auth, guard, async (ctx) => {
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
