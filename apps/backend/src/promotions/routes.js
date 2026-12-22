'use strict';

const { roles } = require('../common/auth');
const service = require('./service');

const adminOnly = roles('admin');
// 促销查看：管理员、店长、门店销售（店员）；新增/编辑/作废/删除仅管理员
const viewerRoles = roles('admin', 'store_manager', 'store_clerk');

async function list(ctx) {
  ctx.body = await service.listPromotions(ctx.app.db, ctx.query, ctx.state.user);
}

async function options(ctx) {
  ctx.body = await service.options(ctx.app.db);
}

async function detail(ctx) {
  ctx.body = await service.getPromotion(ctx.app.db, ctx.params.id);
}

async function create(ctx) {
  ctx.body = await service.createPromotion(ctx.app.db, ctx.request.body || {}, ctx.state.user);
  ctx.status = 201;
}

async function update(ctx) {
  ctx.body = await service.updatePromotion(ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user);
}

async function setStatus(ctx) {
  const body = ctx.request.body || {};
  ctx.body = await service.setPromotionStatus(ctx.app.db, ctx.params.id, body.action, ctx.state.user);
}

async function remove(ctx) {
  ctx.body = await service.deletePromotion(ctx.app.db, ctx.params.id, ctx.state.user);
}

async function preview(ctx) {
  ctx.body = await service.preview(ctx.app.db, ctx.request.body || {}, ctx.state.user);
}

async function consumptionReport(ctx) {
  ctx.body = await service.consumptionReport(ctx.app.db, ctx.query);
}

async function grossMarginReport(ctx) {
  ctx.body = await service.grossMarginReport(ctx.app.db, ctx.query);
}

function mount(router, app) {
  router.get('/pv/api/erp/promotions', app.auth, viewerRoles, list);
  router.get('/pv/api/erp/promotions/options', app.auth, viewerRoles, options);
  router.post('/pv/api/erp/promotions/preview', app.auth, viewerRoles, preview);
  router.get('/pv/api/erp/promotions/reports/consumption', app.auth, viewerRoles, consumptionReport);
  router.get('/pv/api/erp/promotions/reports/gross-margin', app.auth, viewerRoles, grossMarginReport);
  router.get('/pv/api/erp/promotions/:id', app.auth, viewerRoles, detail);
  router.post('/pv/api/erp/promotions', app.auth, adminOnly, create);
  router.patch('/pv/api/erp/promotions/:id', app.auth, adminOnly, update);
  router.post('/pv/api/erp/promotions/:id/status', app.auth, adminOnly, setStatus);
  router.delete('/pv/api/erp/promotions/:id', app.auth, adminOnly, remove);
}

module.exports = { mount };
