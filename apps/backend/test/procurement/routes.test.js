'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const routes = require('../../src/procurement/routes');
const service = require('../../src/procurement/service');
const productAttributes = require('../../src/procurement/product-attributes');

function captureRoutes() {
  const captured = [];
  const router = {
    get(path, ...stack) { captured.push({ method: 'GET', path, stack }); },
    post(path, ...stack) { captured.push({ method: 'POST', path, stack }); },
    put(path, ...stack) { captured.push({ method: 'PUT', path, stack }); },
    patch(path, ...stack) { captured.push({ method: 'PATCH', path, stack }); },
    delete(path, ...stack) { captured.push({ method: 'DELETE', path, stack }); },
  };
  const app = { auth: function authMiddleware() {} };
  routes.mount(router, app);
  return { captured, app };
}

function makeCtx({ params = {}, query = {}, requestBody = {}, headers = {}, user = { id: 7, name: '测试员', role: 'procurement_specialist' } } = {}) {
  const lower = {};
  for (const [key, value] of Object.entries(headers)) lower[key.toLowerCase()] = value;
  const ctx = {
    app: { db: {} },
    state: { user },
    params,
    query,
    request: { body: requestBody },
    body: null,
    status: 200,
    _set: {},
    get(key) { return lower[String(key).toLowerCase()] || ''; },
    set(key, value) { this._set[key] = value; },
  };
  return ctx;
}

const BASE = '/pv/api/erp/procurement';
const ORIGINALS = {};
function patchService(overrides) {
  for (const [key, fn] of Object.entries(overrides)) {
    if (!(key in ORIGINALS)) ORIGINALS[key] = service[key];
    service[key] = fn;
  }
}
function restoreService() {
  for (const [key, fn] of Object.entries(ORIGINALS)) service[key] = fn;
}
test.afterEach(restoreService);

test('mount registers all procurement routes with auth and admin/procurement_specialist guard', () => {
  const { captured, app } = captureRoutes();
  assert.equal(captured.length, 18);
  const keys = captured.map((route) => `${route.method} ${route.path}`);
  assert.ok(keys.includes(`GET ${BASE}/options`));
  assert.ok(keys.includes(`POST ${BASE}/quotes/compare`));
  assert.ok(keys.includes(`POST ${BASE}/quotes/compare/export`));
  assert.ok(keys.includes(`GET ${BASE}/quotes`));
  assert.ok(keys.includes(`POST ${BASE}/quotes`));
  assert.ok(keys.includes(`PATCH ${BASE}/quotes/:id`));
  assert.ok(keys.includes(`DELETE ${BASE}/quotes/:id`));
  assert.ok(keys.includes(`POST ${BASE}/quotes/:id/submit`));
  assert.ok(keys.includes(`POST ${BASE}/quotes/:id/withdraw`));
  assert.ok(keys.includes(`POST ${BASE}/quotes/:id/approve`));
  assert.ok(keys.includes(`POST ${BASE}/quotes/:id/reject`));
  assert.ok(keys.includes(`POST ${BASE}/quotes/:id/transfer`));
  assert.ok(keys.includes(`GET ${BASE}/approvals`));
  assert.ok(keys.includes(`GET ${BASE}/change-logs`));
  assert.ok(keys.includes(`GET ${BASE}/product-attributes`));
  assert.ok(keys.includes(`GET ${BASE}/product-attributes/:productId`));
  assert.ok(keys.includes(`PUT ${BASE}/product-attributes/:productId`));
  const compareIndex = keys.indexOf(`POST ${BASE}/quotes/compare`);
  const exportIndex = keys.indexOf(`POST ${BASE}/quotes/compare/export`);
  const idIndex = keys.indexOf(`GET ${BASE}/quotes/:id`);
  assert.ok(compareIndex < idIndex);
  assert.ok(exportIndex < idIndex);
  const guard = captured[0].stack[1];
  assert.deepEqual(guard.__defaultRoles, ['admin', 'procurement_specialist']);
  for (const route of captured) {
    assert.equal(route.stack[0], app.auth);
    assert.equal(route.stack[1], guard);
    assert.equal(route.stack.length, 3);
    assert.equal(typeof route.stack[2], 'function');
  }
});

function getHandler(captured, method, path) {
  const entry = captured.find((route) => route.method === method && route.path === path);
  assert.ok(entry, `route missing: ${method} ${path}`);
  return entry.stack[2];
}

test('route handlers delegate to service and set responses', async () => {
  const { captured } = captureRoutes();
  const calls = [];
  const record = (name) => async (...args) => {
    calls.push({ name, args });
    return { ok: true, name };
  };
  patchService({
    listOptions: record('listOptions'),
    compareQuotes: record('compareQuotes'),
    exportCompareCsv: async (...args) => {
      calls.push({ name: 'exportCompareCsv', args });
      return { filename: 'x.csv', contentType: 'text/csv; charset=utf-8', content: '\uFEFFa,b' };
    },
    listQuotes: record('listQuotes'),
    createQuote: record('createQuote'),
    getQuoteDetail: async (...args) => {
      calls.push({ name: 'getQuoteDetail', args });
      return { id: 1, status: 'pending', approvals: [{ id: 11, can_act: false }] };
    },
    canActOnApproval: (user, approval) => user.role === 'procurement_specialist' && approval.id === 11,
    updateQuote: record('updateQuote'),
    deleteQuote: record('deleteQuote'),
    submitQuote: record('submitQuote'),
    withdrawQuote: record('withdrawQuote'),
    approveQuote: record('approveQuote'),
    rejectQuote: record('rejectQuote'),
    transferApproval: record('transferApproval'),
    listApprovals: record('listApprovals'),
    listChangeLogs: record('listChangeLogs'),
  });

  let ctx = makeCtx();
  await getHandler(captured, 'GET', `${BASE}/options`)(ctx);
  assert.equal(ctx.body.name, 'listOptions');
  assert.equal(calls[0].args[1].role, 'procurement_specialist');

  ctx = makeCtx({ requestBody: { quote_ids: [1, 2] } });
  await getHandler(captured, 'POST', `${BASE}/quotes/compare`)(ctx);
  assert.equal(ctx.body.name, 'compareQuotes');
  assert.deepEqual(calls.at(-1).args[1].quote_ids, [1, 2]);

  ctx = makeCtx({ requestBody: { scope: 'selected', quote_ids: [1] } });
  await getHandler(captured, 'POST', `${BASE}/quotes/compare/export`)(ctx);
  assert.equal(ctx.body, '\uFEFFa,b');
  assert.equal(ctx._set['Content-Type'], 'text/csv; charset=utf-8');
  assert.equal(ctx._set['Content-Disposition'], 'attachment; filename="x.csv"');

  ctx = makeCtx({ query: { page: '2', keyword: 'DQ' } });
  await getHandler(captured, 'GET', `${BASE}/quotes`)(ctx);
  assert.equal(ctx.body.name, 'listQuotes');
  assert.deepEqual(calls.at(-1).args[1], { page: '2', keyword: 'DQ' });

  ctx = makeCtx({
    requestBody: { supplier_id: 1, product_id: 2, quoted_price: 10 },
    headers: { 'idempotency-key': 'header-key', 'x-request-id': 'req-9' },
  });
  await getHandler(captured, 'POST', `${BASE}/quotes`)(ctx);
  assert.equal(ctx.status, 201);
  assert.equal(ctx.body.name, 'createQuote');
  const createOpts = calls.at(-1).args[3];
  assert.equal(createOpts.idempotencyKey, 'header-key');
  assert.equal(createOpts.requestId, 'req-9');
  assert.equal(createOpts.app, ctx.app);

  ctx = makeCtx({ params: { id: '5' } });
  await getHandler(captured, 'GET', `${BASE}/quotes/:id`)(ctx);
  assert.equal(ctx.body.id, 1);
  assert.equal(ctx.body.approvals[0].can_act, true);
  assert.equal(calls.at(-1).args[1], 5);

  ctx = makeCtx({ params: { id: 'abc' } });
  await assert.rejects(
    getHandler(captured, 'GET', `${BASE}/quotes/:id`)(ctx),
    (error) => error.message === 'quote_not_found' && error.status === 404
  );

  ctx = makeCtx({ params: { id: '6' }, requestBody: { version: 2, title: 'x' } });
  await getHandler(captured, 'PATCH', `${BASE}/quotes/:id`)(ctx);
  assert.equal(ctx.body.name, 'updateQuote');
  assert.equal(calls.at(-1).args[1], 6);
  assert.equal(calls.at(-1).args[2].version, 2);

  ctx = makeCtx({ params: { id: '7' }, query: { version: '3' } });
  await getHandler(captured, 'DELETE', `${BASE}/quotes/:id`)(ctx);
  assert.equal(ctx.body.name, 'deleteQuote');
  assert.equal(calls.at(-1).args[2].version, '3');

  for (const [action, handlerName] of [
    ['submit', 'submitQuote'],
    ['withdraw', 'withdrawQuote'],
    ['approve', 'approveQuote'],
    ['reject', 'rejectQuote'],
    ['transfer', 'transferApproval'],
  ]) {
    ctx = makeCtx({
      params: { id: '8' },
      requestBody: { version: 4, idempotency_key: `body-${action}` },
    });
    await getHandler(captured, 'POST', `${BASE}/quotes/:id/${action}`)(ctx);
    assert.equal(ctx.body.name, handlerName);
    assert.equal(calls.at(-1).args[1], 8);
    assert.equal(calls.at(-1).args[4].idempotencyKey, `body-${action}`);
  }

  ctx = makeCtx({ query: { status: 'pending' } });
  await getHandler(captured, 'GET', `${BASE}/approvals`)(ctx);
  assert.equal(ctx.body.name, 'listApprovals');
  assert.deepEqual(calls.at(-1).args[1], { status: 'pending' });

  ctx = makeCtx({ query: { quote_id: '1' } });
  await getHandler(captured, 'GET', `${BASE}/change-logs`)(ctx);
  assert.equal(ctx.body.name, 'listChangeLogs');
  assert.deepEqual(calls.at(-1).args[1], { quote_id: '1' });

  const attrOrig = { ...productAttributes };
  const attrCalls = [];
  productAttributes.listProductAttributes = async (db, query) => { attrCalls.push(['list', db, query]); return { items: [] }; };
  productAttributes.getProductAttributes = async (db, id) => { attrCalls.push(['get', db, id]); return { product_id: Number(id) }; };
  productAttributes.updateProductAttributes = async (db, id, body, user) => { attrCalls.push(['update', db, id, body, user]); return { product_id: Number(id), ...body }; };
  try {
    ctx = makeCtx({ query: { keyword: 'M10' } });
    await getHandler(captured, 'GET', `${BASE}/product-attributes`)(ctx);
    assert.deepEqual(ctx.body, { items: [] });
    assert.deepEqual(attrCalls.at(-1), ['list', ctx.app.db, { keyword: 'M10' }]);

    ctx = makeCtx({ params: { productId: '3' } });
    await getHandler(captured, 'GET', `${BASE}/product-attributes/:productId`)(ctx);
    assert.equal(ctx.body.product_id, 3);
    assert.deepEqual(attrCalls.at(-1), ['get', ctx.app.db, '3']);

    ctx = makeCtx({ params: { productId: '3' }, requestBody: { can_purchase: 0 } });
    await getHandler(captured, 'PUT', `${BASE}/product-attributes/:productId`)(ctx);
    assert.equal(ctx.body.can_purchase, 0);
    assert.deepEqual(attrCalls.at(-1), ['update', ctx.app.db, '3', { can_purchase: 0 }, ctx.state.user]);
  } finally {
    Object.assign(productAttributes, attrOrig);
  }
});

test('route helpers tolerate empty query/body and non-object ctx.body', async () => {
  const { captured } = captureRoutes();
  patchService({
    listOptions: async () => ({ ok: true }),
    getQuoteDetail: async () => ({ id: 1, approvals: [] }),
    listQuotes: async () => ({ items: [] }),
  });
  let ctx = makeCtx();
  delete ctx.request;
  ctx.query = null;
  ctx.body = 'raw';
  await getHandler(captured, 'GET', `${BASE}/options`)(ctx);
  assert.deepEqual(ctx.body, { ok: true });

  ctx = makeCtx({ params: { id: '1' } });
  delete ctx.request;
  ctx.body = 'pending';
  await getHandler(captured, 'GET', `${BASE}/quotes/:id`)(ctx);
  assert.equal(ctx.body.id, 1);
  assert.deepEqual(ctx.body.approvals, []);

  ctx = makeCtx();
  delete ctx.request;
  ctx.body = 'not an object';
  ctx.app = { db: {}, auth: () => {} };
  patchService({ listQuotes: async () => ({ items: ['x'] }) });
  await getHandler(captured, 'GET', `${BASE}/quotes`)(ctx);
  assert.deepEqual(ctx.body, { items: ['x'] });
});

test('compare export handler works when optional requestId header absent', async () => {
  const { captured } = captureRoutes();
  let received;
  patchService({
    submitQuote: async (db, id, body, user, options) => {
      received = options;
      return { id, status: 'pending' };
    },
  });
  const ctx = makeCtx({ params: { id: '3' }, requestBody: { version: 1 }, headers: {} });
  await getHandler(captured, 'POST', `${BASE}/quotes/:id/submit`)(ctx);
  assert.equal(received.idempotencyKey, null);
  assert.equal(received.requestId, null);
  assert.equal(ctx.body.status, 'pending');
});
