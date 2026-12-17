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
  ctx.body = await service.submitPrice(
    ctx.app.db, ctx.state.user, ctx.params.id, ctx.request.body || {}, actorOf(ctx)
  );
}

async function listRequests(ctx) {
  ctx.body = await service.listRequests(ctx.app.db, ctx.query);
}

async function approveRequest(ctx) {
  const body = ctx.request.body || {};
  ctx.body = await service.reviewRequest(ctx.app.db, ctx.params.id, 'approve', body.note, actorOf(ctx));
}

async function rejectRequest(ctx) {
  const body = ctx.request.body || {};
  ctx.body = await service.reviewRequest(ctx.app.db, ctx.params.id, 'reject', body.note, actorOf(ctx));
}

function mount(router, app) {
  // 供应商自助接口：供应商账号只允许访问该前缀（见 common/permissions.js）
  router.get('/pv/api/erp/supplier/profile', app.auth, roles('supplier'), getProfile);
  router.get('/pv/api/erp/supplier/products', app.auth, roles('supplier'), listProducts);
  router.patch('/pv/api/erp/supplier/products/:id/price', app.auth, roles('supplier'), updatePrice);

  // 管理员：供货价变更审批（供应商账号无权访问）
  router.get('/pv/api/erp/pdm/supplier-price-requests', app.auth, roles('admin'), listRequests);
  router.post('/pv/api/erp/pdm/supplier-price-requests/:id/approve', app.auth, roles('admin'), approveRequest);
  router.post('/pv/api/erp/pdm/supplier-price-requests/:id/reject', app.auth, roles('admin'), rejectRequest);
}

module.exports = { mount };
