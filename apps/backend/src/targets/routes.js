'use strict';

const { roles } = require('../common/auth');
const service = require('./service');

async function list(ctx) {
  ctx.body = await service.listTargets(ctx.app.db, ctx.query, ctx.state.user);
}

async function summary(ctx) {
  ctx.body = await service.targetSummary(ctx.app.db, ctx.query, ctx.state.user);
}

async function create(ctx) {
  ctx.body = await service.createTarget(ctx.app.db, ctx.request.body || {}, ctx.state.user);
  ctx.status = 201;
}

async function update(ctx) {
  ctx.body = await service.updateTarget(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function remove(ctx) {
  ctx.body = await service.removeTarget(ctx.app.db, Number(ctx.params.id), ctx.state.user);
}

async function saveStaffTarget(ctx) {
  ctx.body = await service.saveStaffTarget(ctx.app.db, ctx.request.body || {}, ctx.state.user);
}

async function exportCsv(ctx) {
  const csv = await service.exportTargets(ctx.app.db, ctx.query, ctx.state.user);
  const month = String(ctx.query.year_month || new Date().toISOString().slice(0, 7));
  ctx.type = 'text/csv; charset=utf-8';
  ctx.set('Content-Disposition', `attachment; filename="store-monthly-targets-${month}.csv"`);
  ctx.body = csv;
}

async function settings(ctx) {
  ctx.body = await service.settings(ctx.app.db);
}

async function updateEquivalentSettings(ctx) {
  ctx.body = await service.updateEquivalentSettings(
    ctx.app.db, ctx.request.body || {}, ctx.state.user
  );
}

async function updateConversionRule(ctx) {
  ctx.body = await service.updateConversionRule(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function createStatusRule(ctx) {
  ctx.body = await service.createStatusRule(ctx.app.db, ctx.request.body || {}, ctx.state.user);
  ctx.status = 201;
}

async function updateStatusRule(ctx) {
  ctx.body = await service.updateStatusRule(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function removeStatusRule(ctx) {
  ctx.body = await service.removeStatusRule(ctx.app.db, Number(ctx.params.id), ctx.state.user);
}

function mount(router, app) {
  router.get('/pv/api/erp/project/monthly-targets/summary', app.auth, summary);
  router.get('/pv/api/erp/project/monthly-targets/export', app.auth, roles('admin', 'store_manager'), exportCsv);
  router.get('/pv/api/erp/project/monthly-targets', app.auth, roles('admin', 'store_manager'), list);
  router.post('/pv/api/erp/project/monthly-targets', app.auth, roles('admin', 'store_manager'), create);
  router.post('/pv/api/erp/project/monthly-targets/staff', app.auth, roles('admin', 'store_manager'), saveStaffTarget);
  router.patch('/pv/api/erp/project/monthly-targets/:id', app.auth, roles('admin', 'store_manager'), update);
  router.delete('/pv/api/erp/project/monthly-targets/:id', app.auth, roles('admin'), remove);

  router.get('/pv/api/erp/project/target-settings', app.auth, roles('admin', 'store_manager'), settings);
  router.patch('/pv/api/erp/project/target-settings/equivalent', app.auth, roles('admin'), updateEquivalentSettings);
  router.patch('/pv/api/erp/project/target-settings/conversion-rules/:id', app.auth, roles('admin'), updateConversionRule);
  router.post('/pv/api/erp/project/target-settings/status-rules', app.auth, roles('admin'), createStatusRule);
  router.patch('/pv/api/erp/project/target-settings/status-rules/:id', app.auth, roles('admin'), updateStatusRule);
  router.delete('/pv/api/erp/project/target-settings/status-rules/:id', app.auth, roles('admin'), removeStatusRule);
}

module.exports = { mount };
