'use strict';

const { roles } = require('../common/auth');
const { isAdmin } = require('../common/scope');
const { actorOf } = require('../common/http');
const service = require('./service');

// 非管理员隐藏成本相关字段：cost_price / component_cost_price / bom_cost / margin / cost
// margin 与 bom_cost 可反推出进价，随成本一并隐藏；components 与分页 items 递归处理
const COST_KEYS = ['cost_price', 'component_cost_price', 'bom_cost', 'margin', 'cost'];

function stripCost(value) {
  if (Array.isArray(value)) return value.map(stripCost);
  if (!value || typeof value !== 'object') return value;
  const clone = { ...value };
  for (const key of COST_KEYS) delete clone[key];
  if (clone.components) clone.components = stripCost(clone.components);
  if (clone.items) clone.items = stripCost(clone.items);
  return clone;
}

async function listProducts(ctx) {
  ctx.body = await service.listProducts(ctx.app.db, ctx.query);
}

async function getProduct(ctx) {
  ctx.body = await service.getProduct(ctx.app.db, ctx.params.id);
}

async function listPackages(ctx) {
  ctx.body = await service.listPackages(ctx.app.db, ctx.query);
}

async function listCombinations(ctx) {
  ctx.body = await service.listCombinations(ctx.app.db, ctx.query);
}

async function expandPackage(ctx) {
  ctx.body = await service.expandPackage(ctx.app.db, ctx.params.id, ctx.query.qty);
}

// 成本仅系统管理员可见：查询结果按当前用户过滤成本字段
function hideCost(handler) {
  return async (ctx) => {
    await handler(ctx);
    if (!isAdmin(ctx.state.user)) ctx.body = stripCost(ctx.body);
  };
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

async function saveCombination(ctx) {
  const body = ctx.request.body || {};
  ctx.body = await service.saveCombination(ctx.app.db, ctx.params.id, body.items || [], actorOf(ctx));
}

function mount(router, app) {
  // 查询类：所有登录用户可用（销售开单 / 报价需要选套餐）；成本相关字段仅管理员可见
  router.get('/pv/api/erp/pdm/products', app.auth, hideCost(listProducts));
  router.get('/pv/api/erp/pdm/products/:id', app.auth, hideCost(getProduct));
  router.get('/pv/api/erp/pdm/packages', app.auth, hideCost(listPackages));
  router.get('/pv/api/erp/pdm/combinations', app.auth, hideCost(listCombinations));
  router.get('/pv/api/erp/pdm/packages/:id/expand', app.auth, hideCost(expandPackage));

  // 维护类：仅管理员
  router.post('/pv/api/erp/pdm/products', app.auth, roles('admin'), createProduct);
  router.patch('/pv/api/erp/pdm/products/:id', app.auth, roles('admin'), updateProduct);
  router.put('/pv/api/erp/pdm/products/:id/bom', app.auth, roles('admin'), saveBom);
  router.put('/pv/api/erp/pdm/products/:id/combination', app.auth, roles('admin'), saveCombination);
  router.post('/pv/api/erp/pdm/products/:id/status', app.auth, roles('admin'), setStatus);
}

module.exports = { mount };
