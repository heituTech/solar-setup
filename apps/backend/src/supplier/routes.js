'use strict';

const { roles } = require('../common/auth');
const { actorOf } = require('../common/http');
const service = require('./service');

async function getProfile(ctx) {
  ctx.body = { supplier: await service.getProfile(ctx.app.db, ctx.state.user) };
}

async function listProducts(ctx) {
  ctx.body = await service.listProducts(ctx.app.db, ctx.state.user, ctx.query);
}

async function updatePrice(ctx) {
  ctx.body = await service.updatePrice(
    ctx.app.db, ctx.state.user, ctx.params.id, ctx.request.body || {}, actorOf(ctx)
  );
}

function mount(router, app) {
  // 供应商自助接口：供应商账号只允许访问该前缀（见 common/permissions.js）
  router.get('/pv/api/erp/supplier/profile', app.auth, roles('supplier'), getProfile);
  router.get('/pv/api/erp/supplier/products', app.auth, roles('supplier'), listProducts);
  router.patch('/pv/api/erp/supplier/products/:id/price', app.auth, roles('supplier'), updatePrice);
}

module.exports = { mount };
