'use strict';

const fs = require('fs');
const { roles } = require('../common/auth');
const { isAdmin } = require('../common/scope');
const { notFound } = require('../common/http');
const { buildPackagePdfFile } = require('./package-pdf');
const service = require('./service');
const parameters = require('./parameters');
const notificationEvents = require('../notification/events');

// 非管理员隐藏成本相关字段：cost_price / component_cost_price / bom_cost / margin / cost
// margin 与 bom_cost 可反推出进价，随成本一并隐藏；components 与分页 items 递归处理
const COST_KEYS = [
  'cost_price', 'component_cost_price', 'bom_cost', 'margin', 'gross_margin', 'cost',
  'total_cost_price', 'cost_amount',
];

function stripCost(value) {
  if (Array.isArray(value)) return value.map(stripCost);
  if (!value || typeof value !== 'object') return value;
  const clone = {};
  for (const [key, item] of Object.entries(value)) {
    if (COST_KEYS.includes(key)) continue;
    clone[key] = stripCost(item);
  }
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

// 套餐明细 PDF：请求时即时生成临时文件，流式下载，响应流关闭后立即删除
async function exportPackagePdf(ctx) {
  const detail = await service.getProduct(ctx.app.db, ctx.params.id, ctx.state.user);
  if (detail.product_type !== 'package') notFound('package_not_found');
  const lang = String(ctx.query.lang || 'zh').toLowerCase();
  const { filePath, size, filename } = await buildPackagePdfFile(detail, lang);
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

async function setSaleStatus(ctx) {
  const body = ctx.request.body || {};
  const result = await service.setSaleStatus(
    ctx.app.db, ctx.params.id, body.sale_status, ctx.state.user,
    { reason: body.reason, effective_at: body.effective_at }
  );
  // 定时模式不立即通知（等计划真正执行时由 runSaleStatusPlanScan 触发）
  if (!result.scheduled) {
    await notificationEvents.notifyProductSaleStatus(ctx.app, {
      product: result, saleStatus: result.sale_status, operator: ctx.state.user,
    });
  }
  ctx.body = result;
}

async function listSaleStatusPlans(ctx) {
  ctx.body = await service.listSaleStatusPlans(ctx.app.db, ctx.params.id);
}

async function cancelSaleStatusPlan(ctx) {
  ctx.body = await service.cancelSaleStatusPlan(ctx.app.db, ctx.params.planId, ctx.state.user);
}

async function batchSetSaleStatus(ctx) {
  const body = ctx.request.body || {};
  const result = await service.batchSetSaleStatus(ctx.app.db, body, ctx.state.user);
  await notificationEvents.notifyProductBatchSaleStatus(ctx.app, {
    saleStatus: result.sale_status, affected: result.affected, scope: result.scope, operator: ctx.state.user,
  });
  ctx.body = result;
}

async function batchSetStatus(ctx) {
  const body = ctx.request.body || {};
  ctx.body = await service.batchSetStatus(ctx.app.db, body, ctx.state.user);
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

async function listServicePackages(ctx) {
  ctx.body = await service.listServicePackages(ctx.app.db, ctx.query, ctx.state.user);
}

async function getServicePackage(ctx) {
  ctx.body = await service.getServicePackage(ctx.app.db, ctx.params.id, ctx.state.user);
}

async function createServicePackage(ctx) {
  ctx.body = await service.createServicePackage(ctx.app.db, ctx.request.body || {}, ctx.state.user);
  ctx.status = 201;
}

async function updateServicePackage(ctx) {
  ctx.body = await service.updateServicePackage(ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user);
}

async function deleteServicePackage(ctx) {
  ctx.body = await service.deleteServicePackage(ctx.app.db, ctx.params.id, ctx.state.user);
}

async function previewPackage(ctx) {
  ctx.body = await service.previewPackage(ctx.app.db, ctx.request.body || {});
}

// ---------------- 品类参数模板 & 参数定义（EAV） ----------------
async function getCategoryTemplate(ctx) {
  ctx.body = await parameters.getCategoryTemplate(ctx.app.db, ctx.params.code, {
    includeInactive: ctx.query.include_inactive === '1',
  });
}

async function listParameterDefinitions(ctx) {
  ctx.body = await parameters.listDefinitions(ctx.app.db, ctx.query);
}

async function createParameterDefinition(ctx) {
  ctx.body = await parameters.createDefinition(ctx.app.db, ctx.request.body || {}, ctx.state.user);
  ctx.status = 201;
}

async function updateParameterDefinition(ctx) {
  ctx.body = await parameters.updateDefinition(ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user);
}

async function deleteParameterDefinition(ctx) {
  ctx.body = await parameters.deleteDefinition(ctx.app.db, ctx.params.id, ctx.state.user);
}

async function saveCategoryTemplate(ctx) {
  ctx.body = await parameters.saveCategoryTemplate(ctx.app.db, ctx.params.code, ctx.request.body || {}, ctx.state.user);
}

async function bindCategoryParameter(ctx) {
  ctx.body = await parameters.bindCategoryParameter(
    ctx.app.db, ctx.params.code, ctx.params.parameterId, ctx.state.user
  );
}

async function unbindCategoryParameter(ctx) {
  ctx.body = await parameters.unbindCategoryParameter(
    ctx.app.db, ctx.params.code, ctx.params.parameterId, ctx.state.user
  );
}

function mount(router, app) {
  // 查询类：所有登录用户可用（销售开单 / 报价需要选套餐）；成本相关字段仅管理员可见
  router.get('/pv/api/erp/pdm/products', app.auth, hideCost(listProducts));
  router.get('/pv/api/erp/pdm/products/:id', app.auth, hideCost(getProduct));
  router.get('/pv/api/erp/pdm/packages', app.auth, hideCost(listPackages));
  router.get('/pv/api/erp/pdm/combinations', app.auth, hideCost(listCombinations));
  router.get('/pv/api/erp/pdm/packages/:id/expand', app.auth, hideCost(expandPackage));
  router.get('/pv/api/erp/pdm/packages/:id/export-pdf', app.auth, exportPackagePdf);
  // 服务包：所有登录用户可查看，仅系统管理员可维护
  router.get('/pv/api/erp/pdm/service-packages', app.auth, hideCost(listServicePackages));
  router.get('/pv/api/erp/pdm/service-packages/:id', app.auth, hideCost(getServicePackage));
  router.post('/pv/api/erp/pdm/service-packages', app.auth, roles('admin'), createServicePackage);
  router.patch('/pv/api/erp/pdm/service-packages/:id', app.auth, roles('admin'), updateServicePackage);
  router.delete('/pv/api/erp/pdm/service-packages/:id', app.auth, roles('admin'), deleteServicePackage);
  // 套餐模拟器实时预览：按当前产品/组合/服务/服务包明细计算比例服务价
  router.post('/pv/api/erp/pdm/package-preview', app.auth, hideCost(previewPackage));

  // 品类参数模板：登录用户读取当前品类允许参数（产品录入/编辑动态展示）；管理维护仅管理员
  router.get('/pv/api/erp/pdm/categories/:code/parameters', app.auth, getCategoryTemplate);
  router.put('/pv/api/erp/pdm/categories/:code/parameters', app.auth, roles('admin'), saveCategoryTemplate);
  router.post('/pv/api/erp/pdm/categories/:code/parameters/:parameterId', app.auth, roles('admin'), bindCategoryParameter);
  router.delete('/pv/api/erp/pdm/categories/:code/parameters/:parameterId', app.auth, roles('admin'), unbindCategoryParameter);
  router.get('/pv/api/erp/pdm/parameter-definitions', app.auth, roles('admin'), listParameterDefinitions);
  router.post('/pv/api/erp/pdm/parameter-definitions', app.auth, roles('admin'), createParameterDefinition);
  router.patch('/pv/api/erp/pdm/parameter-definitions/:id', app.auth, roles('admin'), updateParameterDefinition);
  router.delete('/pv/api/erp/pdm/parameter-definitions/:id', app.auth, roles('admin'), deleteParameterDefinition);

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
  // 在售状态（商品上下架状态）统一由产品管理模块维护
  router.post('/pv/api/erp/pdm/products/:id/sale-status', app.auth, roles('admin'), setSaleStatus);
  // 上下架计划查询 / 取消（admin）：支持查看定时任务、撤销待执行计划
  router.get('/pv/api/erp/pdm/products/:id/sale-status-plans', app.auth, roles('admin'), listSaleStatusPlans);
  router.delete('/pv/api/erp/pdm/sale-status-plans/:planId', app.auth, roles('admin'), cancelSaleStatusPlan);
  // 批量上下架：按供应商或品牌维度批量维护在售状态（产品管理专属）
  router.post('/pv/api/erp/pdm/products/batch-sale-status', app.auth, roles('admin'), batchSetSaleStatus);
  // 批量启用/停用：按供应商或品牌维度批量维护启用状态（产品管理专属）
  router.post('/pv/api/erp/pdm/products/batch-status', app.auth, roles('admin'), batchSetStatus);
  router.delete('/pv/api/erp/pdm/products/:id', app.auth,
    roles('admin', 'store_manager', 'store_clerk'), deleteProduct);
}

module.exports = { mount };
