'use strict';

const { roles } = require('../common/auth');
const service = require('./service');
const performanceService = require('./performance-service');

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
  const result = await service.saveStaffTarget(ctx.app.db, ctx.request.body || {}, ctx.state.user);
  // 店长提交 → 待 admin 审批：HTTP 202 + { pending_approval:true, request }
  if (result && result.pending_approval) ctx.status = 202;
  ctx.body = result;
}

async function listStaffTargetChanges(ctx) {
  ctx.body = await service.listStaffTargetChanges(ctx.app.db, ctx.query, ctx.state.user);
}

async function getStaffTargetChange(ctx) {
  ctx.body = await service.getStaffTargetChange(
    ctx.app.db, Number(ctx.params.id), ctx.state.user
  );
}

async function listPerformanceCases(ctx) {
  ctx.body = await performanceService.listCases(ctx.app.db, ctx.query, ctx.state.user);
}

async function listPerformanceEvents(ctx) {
  ctx.body = await performanceService.listEvents(
    ctx.app.db, Number(ctx.params.id), ctx.state.user
  );
}

async function evaluatePerformanceCases(ctx) {
  ctx.body = await performanceService.evaluateCases(
    ctx.app.db, ctx.request.body || {}, ctx.state.user, ctx.app
  );
}

async function addPerformanceEvent(ctx) {
  ctx.body = await performanceService.addCaseEvent(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user, ctx.app
  );
}

async function recoverableObjects(ctx) {
  ctx.body = await performanceService.recoverableObjects(
    ctx.app.db, Number(ctx.params.id), ctx.state.user
  );
}

async function recoverPerformanceObjects(ctx) {
  ctx.body = await performanceService.recoverCaseObjects(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user, ctx.app
  );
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

  // 店员指标/考核配置变更申请（店长发起 → admin 审批；店员不可见）
  router.get('/pv/api/erp/project/staff-target-changes', app.auth, roles('admin', 'store_manager'), listStaffTargetChanges);
  router.get('/pv/api/erp/project/staff-target-changes/:id', app.auth, roles('admin', 'store_manager'), getStaffTargetChange);

  // 销售绩效改进闭环（店员只读本人；评估/事件/回收仅 admin、店长）
  router.get('/pv/api/erp/project/performance-cases', app.auth, roles('admin', 'store_manager', 'store_clerk'), listPerformanceCases);
  router.post('/pv/api/erp/project/performance-cases/evaluate', app.auth, roles('admin', 'store_manager'), evaluatePerformanceCases);
  router.get('/pv/api/erp/project/performance-cases/:id/events', app.auth, roles('admin', 'store_manager', 'store_clerk'), listPerformanceEvents);
  router.post('/pv/api/erp/project/performance-cases/:id/events', app.auth, roles('admin', 'store_manager'), addPerformanceEvent);
  router.get('/pv/api/erp/project/performance-cases/:id/recoverable-objects', app.auth, roles('admin', 'store_manager'), recoverableObjects);
  router.post('/pv/api/erp/project/performance-cases/:id/recover', app.auth, roles('admin', 'store_manager'), recoverPerformanceObjects);

  router.get('/pv/api/erp/project/target-settings', app.auth, roles('admin', 'store_manager'), settings);
  router.patch('/pv/api/erp/project/target-settings/equivalent', app.auth, roles('admin'), updateEquivalentSettings);
  router.patch('/pv/api/erp/project/target-settings/conversion-rules/:id', app.auth, roles('admin'), updateConversionRule);
  router.post('/pv/api/erp/project/target-settings/status-rules', app.auth, roles('admin'), createStatusRule);
  router.patch('/pv/api/erp/project/target-settings/status-rules/:id', app.auth, roles('admin'), updateStatusRule);
  router.delete('/pv/api/erp/project/target-settings/status-rules/:id', app.auth, roles('admin'), removeStatusRule);
}

module.exports = { mount };
