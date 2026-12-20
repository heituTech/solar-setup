'use strict';

const { roles } = require('../common/auth');
const { isAdmin } = require('../common/scope');
const service = require('./service');

// 非管理员隐藏成本相关字段：cost_price / component_cost_price / bom_cost / margin / cost
// margin 与 bom_cost 可反推出进价，随成本一并隐藏；components 与分页 items 递归处理
const COST_KEYS = ['cost_price', 'component_cost_price', 'bom_cost', 'margin', 'gross_margin', 'cost'];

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
  ctx.body = await service.listProducts(ctx.app.db, ctx.query, ctx.state.user);
}

async function getProduct(ctx) {
  ctx.body = await service.getProduct(ctx.app.db, ctx.params.id, ctx.state.user);
}

async function listPackages(ctx) {
  ctx.body = await service.listPackages(ctx.app.db, ctx.query, ctx.state.user);
}

async function listCombinations(ctx) {
  ctx.body = await service.listCombinations(ctx.app.db, ctx.query);
}

async function expandPackage(ctx) {
  ctx.body = await service.expandPackage(ctx.app.db, ctx.params.id, ctx.query.qty, ctx.state.user);
}

// 成本仅系统管理员可见：查询结果按当前用户过滤成本字段
function hideCost(handler) {
  return async (ctx) => {
    await handler(ctx);
    if (!isAdmin(ctx.state.user)) ctx.body = stripCost(ctx.body);
  };
}

async function createProduct(ctx) {
  ctx.body = await service.createProduct(ctx.app.db, ctx.request.body || {}, ctx.state.user);
  ctx.status = 201;
}

async function updateProduct(ctx) {
  ctx.body = await service.updateProduct(ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user);
}

async function saveBom(ctx) {
  const body = ctx.request.body || {};
  ctx.body = await service.saveBom(ctx.app.db, ctx.params.id, body.items || [], ctx.state.user);
}

async function setStatus(ctx) {
  const body = ctx.request.body || {};
  ctx.body = await service.setStatus(ctx.app.db, ctx.params.id, body.status, ctx.state.user);
}

async function deleteProduct(ctx) {
  ctx.body = await service.deleteProduct(ctx.app.db, ctx.params.id, ctx.state.user);
}

async function saveCombination(ctx) {
  const body = ctx.request.body || {};
  ctx.body = await service.saveCombination(ctx.app.db, ctx.params.id, body.items || [], ctx.state.user);
}

async function requestPublish(ctx) {
  ctx.body = await service.requestPublish(
    ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user
  );
  ctx.status = 201;
}

async function setPackageStatus(ctx) {
  const body = ctx.request.body || {};
  ctx.body = await service.setPackageStatus(ctx.app.db, ctx.params.id, body.action, ctx.state.user);
}

function mount(router, app) {
  // 查询类：所有登录用户可用（销售开单 / 报价需要选套餐）；成本相关字段仅管理员可见
  router.get('/pv/api/erp/pdm/products', app.auth, hideCost(listProducts));
  router.get('/pv/api/erp/pdm/products/:id', app.auth, hideCost(getProduct));
  router.get('/pv/api/erp/pdm/packages', app.auth, hideCost(listPackages));
  router.get('/pv/api/erp/pdm/combinations', app.auth, hideCost(listCombinations));
  router.get('/pv/api/erp/pdm/packages/:id/expand', app.auth, hideCost(expandPackage));

  // 套餐：门店角色可自建模拟套餐，默认仅创建者可见；上架需店长审批
  router.post('/pv/api/erp/pdm/products', app.auth, roles('admin', 'store_manager', 'store_clerk'), createProduct);
  router.patch('/pv/api/erp/pdm/products/:id', app.auth, roles('admin', 'store_manager', 'store_clerk'), updateProduct);
  router.put('/pv/api/erp/pdm/products/:id/bom', app.auth, roles('admin', 'store_manager', 'store_clerk'), saveBom);
  router.post('/pv/api/erp/pdm/products/:id/publish-request', app.auth,
    roles('admin', 'store_manager', 'store_clerk'), requestPublish);
  router.post('/pv/api/erp/pdm/products/:id/package-status', app.auth,
    roles('admin', 'store_manager', 'store_clerk'), setPackageStatus);

  // 产品组合与启停仍仅管理员维护；物理删除：管理员可删任意产品，套餐创建者可删本人套餐
  router.put('/pv/api/erp/pdm/products/:id/combination', app.auth, roles('admin'), saveCombination);
  router.post('/pv/api/erp/pdm/products/:id/status', app.auth, roles('admin'), setStatus);
  router.delete('/pv/api/erp/pdm/products/:id', app.auth,
    roles('admin', 'store_manager', 'store_clerk'), deleteProduct);
}

module.exports = { mount };
