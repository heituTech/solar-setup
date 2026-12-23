'use strict';

const { roles } = require('../common/auth');
const { notFound } = require('../common/http');
const service = require('./service');
const productAttributes = require('./product-attributes');

const BASE = '/pv/api/erp/procurement';
const guard = roles('admin', 'procurement_specialist');

function bodyOf(ctx) {
  if (ctx.request && ctx.request.body && typeof ctx.request.body === 'object') return ctx.request.body;
  if (ctx.body && typeof ctx.body === 'object') return ctx.body;
  return {};
}

function queryOf(ctx) {
  return (ctx.query && typeof ctx.query === 'object') ? ctx.query : {};
}

function optionsOf(ctx, body = {}) {
  const headerKey = typeof ctx.get === 'function' ? ctx.get('idempotency-key') : null;
  return {
    idempotencyKey: headerKey || body.idempotency_key || null,
    app: ctx.app,
    requestId: (typeof ctx.get === 'function' ? ctx.get('x-request-id') : null) || (ctx.state && ctx.state.requestId) || null,
  };
}

function parseId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1) notFound('quote_not_found');
  return id;
}

function mount(router, app) {
  // 元数据：主数据供应商/产品 + 可转办审批人，全部复用主数据 suppliers/products
  router.get(`${BASE}/options`, app.auth, guard, async (ctx) => {
    ctx.body = await service.listOptions(ctx.app.db, ctx.state.user);
  });

  // 报价对比与导出（必须定义在 /quotes/:id 之前）
  router.post(`${BASE}/quotes/compare`, app.auth, guard, async (ctx) => {
    ctx.body = await service.compareQuotes(ctx.app.db, bodyOf(ctx));
  });
  router.post(`${BASE}/quotes/compare/export`, app.auth, guard, async (ctx) => {
    const body = bodyOf(ctx);
    const result = await service.exportCompareCsv(ctx.app.db, body);
    ctx.set('Content-Type', result.contentType);
    ctx.set('Content-Disposition', `attachment; filename="${result.filename}"`);
    ctx.body = result.content;
  });

  // 经销商报价列表：多维度聚合筛选 + 偏移/游标双分页
  router.get(`${BASE}/quotes`, app.auth, guard, async (ctx) => {
    ctx.body = await service.listQuotes(ctx.app.db, queryOf(ctx));
  });
  router.post(`${BASE}/quotes`, app.auth, guard, async (ctx) => {
    const body = bodyOf(ctx);
    const result = await service.createQuote(ctx.app.db, body, ctx.state.user, optionsOf(ctx, body));
    ctx.status = 201;
    ctx.body = result;
  });
  router.get(`${BASE}/quotes/:id`, app.auth, guard, async (ctx) => {
    const detail = await service.getQuoteDetail(ctx.app.db, parseId(ctx.params.id));
    if (!detail) notFound('quote_not_found');
    detail.approvals = (detail.approvals || []).map((approval) => ({
      ...approval,
      can_act: service.canActOnApproval(ctx.state.user, { ...approval, quote_status: detail.status }),
    }));
    ctx.body = detail;
  });
  router.patch(`${BASE}/quotes/:id`, app.auth, guard, async (ctx) => {
    const body = bodyOf(ctx);
    ctx.body = await service.updateQuote(ctx.app.db, parseId(ctx.params.id), body, ctx.state.user, optionsOf(ctx, body));
  });
  router.delete(`${BASE}/quotes/:id`, app.auth, guard, async (ctx) => {
    const params = { ...queryOf(ctx), ...bodyOf(ctx) };
    ctx.body = await service.deleteQuote(ctx.app.db, parseId(ctx.params.id), params, ctx.state.user, optionsOf(ctx, params));
  });

  // 多级审批流转
  router.post(`${BASE}/quotes/:id/submit`, app.auth, guard, async (ctx) => {
    const body = bodyOf(ctx);
    ctx.body = await service.submitQuote(ctx.app.db, parseId(ctx.params.id), body, ctx.state.user, optionsOf(ctx, body));
  });
  router.post(`${BASE}/quotes/:id/withdraw`, app.auth, guard, async (ctx) => {
    const body = bodyOf(ctx);
    ctx.body = await service.withdrawQuote(ctx.app.db, parseId(ctx.params.id), body, ctx.state.user, optionsOf(ctx, body));
  });
  router.post(`${BASE}/quotes/:id/approve`, app.auth, guard, async (ctx) => {
    const body = bodyOf(ctx);
    ctx.body = await service.approveQuote(ctx.app.db, parseId(ctx.params.id), body, ctx.state.user, optionsOf(ctx, body));
  });
  router.post(`${BASE}/quotes/:id/reject`, app.auth, guard, async (ctx) => {
    const body = bodyOf(ctx);
    ctx.body = await service.rejectQuote(ctx.app.db, parseId(ctx.params.id), body, ctx.state.user, optionsOf(ctx, body));
  });
  router.post(`${BASE}/quotes/:id/transfer`, app.auth, guard, async (ctx) => {
    const body = bodyOf(ctx);
    ctx.body = await service.transferApproval(ctx.app.db, parseId(ctx.params.id), body, ctx.state.user, optionsOf(ctx, body));
  });

  // 审批任务列表与变更快照日志
  router.get(`${BASE}/approvals`, app.auth, guard, async (ctx) => {
    ctx.body = await service.listApprovals(ctx.app.db, queryOf(ctx), ctx.state.user);
  });
  router.get(`${BASE}/change-logs`, app.auth, guard, async (ctx) => {
    ctx.body = await service.listChangeLogs(ctx.app.db, queryOf(ctx));
  });

  // 采购业务属性（是否可采购 / 是否需要补货 / 供应商是否还供货）：仅采购管理模块维护
  router.get(`${BASE}/product-attributes`, app.auth, guard, async (ctx) => {
    ctx.body = await productAttributes.listProductAttributes(ctx.app.db, queryOf(ctx));
  });
  router.get(`${BASE}/product-attributes/:productId`, app.auth, guard, async (ctx) => {
    ctx.body = await productAttributes.getProductAttributes(ctx.app.db, ctx.params.productId);
  });
  router.put(`${BASE}/product-attributes/:productId`, app.auth, guard, async (ctx) => {
    const body = bodyOf(ctx);
    ctx.body = await productAttributes.updateProductAttributes(
      ctx.app.db, ctx.params.productId, body, ctx.state.user
    );
  });
}

module.exports = { mount };
