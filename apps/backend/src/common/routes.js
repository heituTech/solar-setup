'use strict';

const { pageParams, paged } = require('./http');
const files = require('./files');

const API_PREFIX = '/pv/api/erp';

async function health(ctx) {
  await ctx.app.db.query('SELECT 1');
  ctx.body = { status: 'ok', service: 'erp', time: new Date().toISOString() };
}

async function auditLogs(ctx) {
  const { page, pageSize, offset } = pageParams(ctx.query);
  const where = [];
  const params = [];
  for (const field of ['module', 'entity', 'action']) {
    if (ctx.query[field]) { where.push(`${field} = ?`); params.push(ctx.query[field]); }
  }
  if (ctx.query.entity_id) {
    where.push('entity_id = ?');
    params.push(String(ctx.query.entity_id));
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await ctx.app.db.query(`SELECT COUNT(*) AS total FROM audit_logs ${clause}`, params);
  const [items] = await ctx.app.db.query(
    `SELECT id, module, entity, entity_id, action, actor_id, actor_name, before_json, after_json, remark, created_at
     FROM audit_logs ${clause} ORDER BY id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  ctx.body = paged(items, total, page, pageSize);
}

function mount(router, app) {
  router.get(`${API_PREFIX}/health`, health);
  router.get(`${API_PREFIX}/audit-logs`, app.auth, auditLogs);
  files.mount(router, app);
}

module.exports = { mount };
