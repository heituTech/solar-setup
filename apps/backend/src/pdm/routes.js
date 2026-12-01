'use strict';

const { roles } = require('../common/auth');
const { actorOf } = require('../common/http');
const service = require('./service');

async function listProducts(ctx) {
  ctx.body = await service.listProducts(ctx.app.db, ctx.query);
}

async function getProduct(ctx) {
  ctx.body = await service.getProduct(ctx.app.db, ctx.params.id);
}

async function createProduct(ctx) {
  ctx.body = await service.createProduct(ctx.app.db, ctx.request.body || {}, actorOf(ctx));
  ctx.status = 201;
}

async function updateProduct(ctx) {
  ctx.body = await service.updateProduct(ctx.app.db, ctx.params.id, ctx.request.body || {}, actorOf(ctx));
}

async function saveBom(ctx) {
  const body = ctx.request.body || {};
  ctx.body = await service.saveBom(ctx.app.db, ctx.params.id, body.items || [], actorOf(ctx));
}

async function setStatus(ctx) {
  const body = ctx.request.body || {};
  ctx.body = await service.setStatus(ctx.app.db, ctx.params.id, body.status, actorOf(ctx));
}

async function listPackages(ctx) {
  ctx.body = await service.listPackages(ctx.app.db, ctx.query);
}

async function listCombinations(ctx) {
  ctx.body = await service.listCombinations(ctx.app.db, ctx.query);
}

async function saveCombination(ctx) {
  const body = ctx.request.body || {};
  ctx.body = await service.saveCombination(ctx.app.db, ctx.params.id, body.items || [], actorOf(ctx));
}

async function expandPackage(ctx) {
  ctx.body = await service.expandPackage(ctx.app.db, ctx.params.id, ctx.query.qty);
}

function mount(router, app) {
  // 查询类：所有登录用户可用（销售开单 / 报价需要选套餐）
  router.get('/pv/api/erp/pdm/products', app.auth, listProducts);
  router.get('/pv/api/erp/pdm/products/:id', app.auth, getProduct);
  router.get('/pv/api/erp/pdm/packages', app.auth, listPackages);
  router.get('/pv/api/erp/pdm/combinations', app.auth, listCombinations);
  router.get('/pv/api/erp/pdm/packages/:id/expand', app.auth, expandPackage);

  // 维护类：仅管理员
  router.post('/pv/api/erp/pdm/products', app.auth, roles('admin'), createProduct);
  router.patch('/pv/api/erp/pdm/products/:id', app.auth, roles('admin'), updateProduct);
  router.put('/pv/api/erp/pdm/products/:id/bom', app.auth, roles('admin'), saveBom);
  router.put('/pv/api/erp/pdm/products/:id/combination', app.auth, roles('admin'), saveCombination);
  router.post('/pv/api/erp/pdm/products/:id/status', app.auth, roles('admin'), setStatus);
}

module.exports = { mount };
