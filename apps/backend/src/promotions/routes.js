'use strict';

const { roles } = require('../common/auth');
const service = require('./service');

const adminOnly = roles('admin');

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
  router.get('/pv/api/erp/promotions', app.auth, adminOnly, list);
  router.get('/pv/api/erp/promotions/options', app.auth, adminOnly, options);
  router.post('/pv/api/erp/promotions/preview', app.auth, adminOnly, preview);
  router.get('/pv/api/erp/promotions/reports/consumption', app.auth, adminOnly, consumptionReport);
  router.get('/pv/api/erp/promotions/reports/gross-margin', app.auth, adminOnly, grossMarginReport);
  router.get('/pv/api/erp/promotions/:id', app.auth, adminOnly, detail);
  router.post('/pv/api/erp/promotions', app.auth, adminOnly, create);
  router.patch('/pv/api/erp/promotions/:id', app.auth, adminOnly, update);
  router.post('/pv/api/erp/promotions/:id/status', app.auth, adminOnly, setStatus);
  router.delete('/pv/api/erp/promotions/:id', app.auth, adminOnly, remove);
}

module.exports = { mount };
