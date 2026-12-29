'use strict';

const fs = require('fs');
const { buildOrderSimulationPdfFile } = require('./pdf');
const { operationLogger } = require('./operation-log');
const policy = require('./policy');
const lifecycle = require('./lifecycle');
const service = require('./service');

function allowRoles(...allowedRoles) {
  return async function roleGuard(ctx, next) {
    policy.assertRoleAllowed(ctx.state.user, allowedRoles);
    await next();
  };
}
const readAccess = allowRoles(...policy.READ_ROLES);
const createAccess = allowRoles(...policy.CREATE_ROLES);
const adminOnly = allowRoles('admin');

function metaOf(ctx) {
  return {
    ip: ctx.ip || ctx.request?.ip,
    user_agent: ctx.get?.('user-agent') || ctx.request?.headers?.['user-agent'],
    request_id: ctx.state.requestId || ctx.get?.('x-request-id'),
  };
}

async function options(ctx) {
  ctx.body = await service.options(ctx.app.db);
}

async function calculate(ctx) {
  ctx.body = await service.calculate(ctx.app.db, ctx.request.body || {}, ctx.state.user);
}

async function listSimulations(ctx) {
  ctx.body = await service.listSimulations(ctx.app.db, ctx.query, ctx.state.user);
}

async function creatorOptions(ctx) {
  ctx.body = { items: await service.creatorOptions(ctx.app.db, ctx.state.user) };
}

async function createSimulation(ctx) {
  ctx.body = await service.createSimulation(ctx.app.db, ctx.request.body || {}, ctx.state.user, metaOf(ctx));
  ctx.status = 201;
}

async function updateSimulation(ctx) {
  ctx.body = await service.updateSimulation(
    ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user, metaOf(ctx)
  );
}

async function getSimulation(ctx) {
  ctx.body = await service.getSimulation(ctx.app.db, ctx.params.id, ctx.state.user);
}

async function deleteSimulation(ctx) {
  ctx.body = await service.deleteSimulation(ctx.app.db, ctx.params.id, ctx.state.user, metaOf(ctx));
}

async function extendSimulation(ctx) {
  ctx.body = await service.extendSimulation(
    ctx.app.db, ctx.params.id, ctx.state.user, ctx.request.body || {}, metaOf(ctx)
  );
}

async function restoreSimulation(ctx) {
  ctx.body = await service.restoreSimulation(ctx.app.db, ctx.params.id, ctx.state.user, metaOf(ctx));
}

async function runLifecycle(ctx) {
  ctx.body = await lifecycle.runLifecycleScan(ctx.app.db, { useLock: true });
}

// 订单模拟单 PDF：请求时即时生成临时文件，流式下载，响应流关闭后立即删除
async function exportSimulationPdf(ctx) {
  const detail = await service.getSimulation(ctx.app.db, ctx.params.id, ctx.state.user);
  const lang = String(ctx.query.lang || 'zh').toLowerCase();
  const { filePath, size, filename } = await buildOrderSimulationPdfFile(detail, lang);
  ctx.status = 200;
  ctx.type = 'application/pdf';
  ctx.set('Content-Disposition', `attachment; filename="${filename}"`);
  ctx.set('Content-Length', String(size));
  ctx.set('Cache-Control', 'no-store');

  const stream = fs.createReadStream(filePath);
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    fs.unlink(filePath, () => {});
  };
  stream.once('close', cleanup);
  stream.once('error', () => stream.destroy());
  ctx.res.once('close', () => {
    if (!stream.destroyed) stream.destroy();
  });
  ctx.body = stream;
}

function mount(router, app) {
  const base = '/pv/api/erp/order-simulator';
  router.get(`${base}/options`, app.auth, operationLogger('options'), readAccess, options);
  router.post(`${base}/calculate`, app.auth, operationLogger('calculate'), createAccess, calculate);

  router.get(`${base}/simulations`, app.auth, operationLogger('list'), readAccess, listSimulations);
  router.get(`${base}/simulations/creator-options`, app.auth, operationLogger('creator_options'), readAccess, creatorOptions);
  router.post(`${base}/simulations`, app.auth, operationLogger('create', { idFromResponse: true }), createAccess, createSimulation);

  router.post(`${base}/simulations/:id/extend`, app.auth, operationLogger('extend'), readAccess, extendSimulation);
  router.post(`${base}/simulations/:id/restore`, app.auth, operationLogger('restore'), adminOnly, restoreSimulation);
  router.post(`${base}/lifecycle/run`, app.auth, operationLogger('lifecycle_run'), adminOnly, runLifecycle);
  router.put(`${base}/simulations/:id`, app.auth, operationLogger('update'), createAccess, updateSimulation);
  router.get(`${base}/simulations/:id/export-pdf`, app.auth, operationLogger('export_pdf'), readAccess, exportSimulationPdf);
  router.get(`${base}/simulations/:id`, app.auth, operationLogger('view'), readAccess, getSimulation);
  router.delete(`${base}/simulations/:id`, app.auth, operationLogger('delete'), createAccess, deleteSimulation);
}

module.exports = { mount };
