'use strict';

const fs = require('fs');
const { roles } = require('../common/auth');
const { buildOrderSimulationPdfFile } = require('./pdf');
const service = require('./service');

const allowed = roles('admin', 'store_manager', 'store_clerk');

async function options(ctx) {
  ctx.body = await service.options(ctx.app.db);
}

async function calculate(ctx) {
  ctx.body = await service.calculate(ctx.app.db, ctx.request.body || {}, ctx.state.user);
}

async function listSimulations(ctx) {
  ctx.body = await service.listSimulations(ctx.app.db, ctx.query, ctx.state.user);
}

async function createSimulation(ctx) {
  ctx.body = await service.createSimulation(ctx.app.db, ctx.request.body || {}, ctx.state.user);
  ctx.status = 201;
}

async function getSimulation(ctx) {
  ctx.body = await service.getSimulation(ctx.app.db, ctx.params.id, ctx.state.user);
}

async function deleteSimulation(ctx) {
  ctx.body = await service.deleteSimulation(ctx.app.db, ctx.params.id, ctx.state.user);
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
  router.get('/pv/api/erp/order-simulator/options', app.auth, allowed, options);
  router.post('/pv/api/erp/order-simulator/calculate', app.auth, allowed, calculate);
  router.get('/pv/api/erp/order-simulator/simulations', app.auth, allowed, listSimulations);
  router.get('/pv/api/erp/order-simulator/simulations/:id/export-pdf', app.auth, allowed, exportSimulationPdf);
  router.get('/pv/api/erp/order-simulator/simulations/:id', app.auth, allowed, getSimulation);
  router.post('/pv/api/erp/order-simulator/simulations', app.auth, allowed, createSimulation);
  router.delete('/pv/api/erp/order-simulator/simulations/:id', app.auth, allowed, deleteSimulation);
}

module.exports = { mount };
