'use strict';

const crypto = require('crypto');
const { withTransaction, parseJson } = require('@solar/service-kit');
const {
  badRequest, conflict, forbidden, notFound,
} = require('../common/http');
const audit = require('../common/audit');
const { nextCode } = require('../common/codes');
const notificationService = require('../notification/service');
const procurementCost = require('../procurement-cost/service');
const logic = require('./logic');

const ALLOWED_ROLES = ['admin', 'procurement_specialist'];

const QUOTE_SELECT = `SELECT q.*,
  s.code AS supplier_code, s.name AS supplier_name, s.status AS supplier_status,
  p.code AS product_code, p.name AS product_name, p.category AS product_category,
  p.brand AS product_brand, p.model AS product_model, p.unit AS product_unit,
  p.status AS product_status, p.gross_margin AS product_gross_margin
  FROM dealer_quotes q
  LEFT JOIN suppliers s ON s.id = q.supplier_id
  LEFT JOIN products p ON p.id = q.product_id`;

const SORT_COLUMNS = {
  quote_no: 'q.quote_no',
  supplier_name: 's.name',
  product_name: 'p.name',
  quoted_price: 'q.quoted_price',
  sale_price: 'q.sale_price',
  gross_margin_rate: 'q.gross_margin_rate',
  moq: 'q.moq',
  lead_time_days: 'q.lead_time_days',
  warranty_months: 'q.warranty_months',
  valid_from: 'q.valid_from',
  valid_until: 'q.valid_until',
  status: 'q.status',
  created_at: 'q.created_at',
  updated_at: 'q.updated_at',
  id: 'q.id',
};

const QUOTE_SNAPSHOT_FIELDS = [
  'id', 'quote_no', 'title', 'supplier_id', 'product_id', 'currency', 'quoted_price',
  'sale_price', 'gross_margin_rate', 'margin_source', 'moq', 'lead_time_days',
  'warranty_months', 'payment_terms', 'delivery_place', 'valid_from', 'valid_until',
  'remark', 'status', 'version', 'created_by', 'created_by_name',
];

function toNumber(value, fallback = null) {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function mapQuoteRow(row, today = logic.todayString()) {
  if (!row) return null;
  const mapped = {
    ...row,
    id: Number(row.id),
    supplier_id: toNumber(row.supplier_id),
    product_id: toNumber(row.product_id),
    quoted_price: toNumber(row.quoted_price, 0),
    sale_price: toNumber(row.sale_price, 0),
    gross_margin_rate: toNumber(row.gross_margin_rate, 0),
    moq: toNumber(row.moq, 0),
    lead_time_days: toNumber(row.lead_time_days, 0),
    warranty_months: toNumber(row.warranty_months, 0),
    version: toNumber(row.version, 1),
    created_by: toNumber(row.created_by),
    product_gross_margin: toNumber(row.product_gross_margin),
  };
  const validity = logic.evaluateQuoteValidity(mapped, { today });
  mapped.is_valid = validity.valid;
  mapped.invalid_reasons = validity.reasons;
  return mapped;
}

function mapApprovalRow(row) {
  if (!row) return null;
  return {
    ...row,
    id: Number(row.id),
    quote_id: Number(row.quote_id),
    supplier_id: Number(row.supplier_id),
    round: toNumber(row.round, 1),
    step_no: toNumber(row.step_no, 1),
    assignee_id: toNumber(row.assignee_id),
    version: toNumber(row.version, 1),
    acted_by: toNumber(row.acted_by),
    created_by: toNumber(row.created_by),
    quote_version: row.quote_version === undefined ? undefined : toNumber(row.quote_version, 1),
    quoted_price: row.quoted_price === undefined ? undefined : toNumber(row.quoted_price, 0),
    sale_price: row.sale_price === undefined ? undefined : toNumber(row.sale_price, 0),
    gross_margin_rate: row.gross_margin_rate === undefined ? undefined : toNumber(row.gross_margin_rate, 0),
  };
}

function quoteSnapshot(quote) {
  if (!quote) return null;
  const snapshot = {};
  for (const field of QUOTE_SNAPSHOT_FIELDS) {
    if (quote[field] !== undefined) snapshot[field] = quote[field];
  }
  return snapshot;
}

function approvalSnapshot(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    quote_id: Number(row.quote_id),
    supplier_id: Number(row.supplier_id),
    round: Number(row.round),
    step_no: Number(row.step_no),
    step_name: row.step_name,
    approver_role: row.approver_role,
    assignee_id: toNumber(row.assignee_id),
    assignee_name: row.assignee_name,
    status: row.status,
    comment: row.comment,
    acted_by: toNumber(row.acted_by),
    acted_by_name: row.acted_by_name,
    version: toNumber(row.version, 1),
  };
}

function normalizeIdempotencyKey(value) {
  if (value === null || value === undefined) return null;
  const key = String(value).trim();
  if (!key) return null;
  if (key.length > 80) badRequest('idempotency_key_too_long');
  return key;
}

function hashRequest(action, payload, actorId) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ action, actor_id: actorId || null, payload: payload || {} }))
    .digest('hex');
}

function parseIntStrict(value, field, { required = false, min = 0, max = null, fallback = null } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) badRequest(`${field}_required`);
    return fallback;
  }
  const num = Number(value);
  if (!Number.isInteger(num)) badRequest(`invalid_${field}`);
  if (num < min || (max !== null && num > max)) badRequest(`invalid_${field}`);
  return num;
}

function parseMoneyStrict(value, field, { required = false, fallback = null, allowZero = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) badRequest(`${field}_required`);
    return fallback;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || (!allowZero && num === 0)) badRequest(`invalid_${field}`);
  return logic.roundMoney(num);
}

function parseOptionalText(value, field, max, fallback = null) {
  if (value === undefined || value === null) return fallback;
  const text = String(value).trim();
  if (!text) return null;
  if (text.length > max) badRequest(`${field}_too_long`);
  return text;
}

function formatDateObject(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

function addDays(dateText, days) {
  const date = new Date(`${dateText}T00:00:00`);
  date.setDate(date.getDate() + days);
  return formatDateObject(date);
}

function isValidDateOnly(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return false;
  return formatDateObject(date) === value;
}

function parseDateField(value, field) {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value).trim();
  if (!isValidDateOnly(text)) badRequest(`invalid_${field}`);
  return text;
}

function parseVersion(value) {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1) badRequest('version_required');
  return num;
}

function buildQuoteInput(body = {}, before = null, { isCreate = true } = {}) {
  const base = isCreate
    ? {
      supplier_id: null, product_id: null, title: null, currency: 'USD', quoted_price: null,
      gross_margin_rate: null, moq: 1, lead_time_days: 0, warranty_months: 0,
      payment_terms: null, delivery_place: null, valid_from: null, valid_until: null, remark: null,
    }
    : {
      supplier_id: before.supplier_id,
      product_id: before.product_id,
      title: before.title,
      currency: before.currency,
      quoted_price: before.quoted_price,
      gross_margin_rate: before.margin_source === 'quote_margin' ? before.gross_margin_rate : null,
      moq: before.moq,
      lead_time_days: before.lead_time_days,
      warranty_months: before.warranty_months,
      payment_terms: before.payment_terms,
      delivery_place: before.delivery_place,
      valid_from: before.valid_from,
      valid_until: before.valid_until,
      remark: before.remark,
    };
  const has = (key) => Object.prototype.hasOwnProperty.call(body, key);
  const pick = (key, fallback) => (has(key) ? body[key] : fallback);
  const supplierId = parseIntStrict(pick('supplier_id', base.supplier_id), 'supplier_id', { required: true, min: 1 });
  const productId = parseIntStrict(pick('product_id', base.product_id), 'product_id', { required: true, min: 1 });
  const quotedPrice = parseMoneyStrict(pick('quoted_price', base.quoted_price), 'quoted_price', { required: true });
  let quoteMargin = pick('gross_margin_rate', base.gross_margin_rate);
  if (quoteMargin !== null && quoteMargin !== undefined && quoteMargin !== '') {
    const margin = Number(quoteMargin);
    if (!Number.isFinite(margin) || margin <= 0 || margin >= 100) badRequest('invalid_gross_margin_rate');
    quoteMargin = logic.roundRate(margin);
  } else {
    quoteMargin = null;
  }
  let currency = parseOptionalText(pick('currency', base.currency), 'currency', 10, 'USD') || 'USD';
  currency = currency.toUpperCase();
  let validFrom = parseDateField(pick('valid_from', base.valid_from), 'valid_from');
  let validUntil = parseDateField(pick('valid_until', base.valid_until), 'valid_until');
  if (isCreate && !validFrom && !validUntil) {
    validFrom = logic.todayString();
    validUntil = addDays(validFrom, 30);
  }
  if (validFrom && validUntil && validFrom > validUntil) badRequest('invalid_validity_period');
  return {
    supplier_id: supplierId,
    product_id: productId,
    title: parseOptionalText(pick('title', base.title), 'title', 160),
    currency,
    quoted_price: quotedPrice,
    gross_margin_rate: quoteMargin,
    moq: parseIntStrict(pick('moq', base.moq), 'moq', { min: 1, fallback: 1 }),
    lead_time_days: parseIntStrict(pick('lead_time_days', base.lead_time_days), 'lead_time_days', { min: 0, fallback: 0 }),
    warranty_months: parseIntStrict(pick('warranty_months', base.warranty_months), 'warranty_months', { min: 0, fallback: 0 }),
    payment_terms: parseOptionalText(pick('payment_terms', base.payment_terms), 'payment_terms', 160),
    delivery_place: parseOptionalText(pick('delivery_place', base.delivery_place), 'delivery_place', 160),
    valid_from: validFrom,
    valid_until: validUntil,
    remark: parseOptionalText(pick('remark', base.remark), 'remark', 500),
  };
}

async function ensureSupplierAndProduct(executor, supplierId, productId, { requireActive = true } = {}) {
  const [[supplier]] = await executor.query(
    'SELECT id, code, name, status, contact, phone, email FROM suppliers WHERE id = ? LIMIT 1',
    [supplierId]
  );
  if (!supplier) badRequest('supplier_not_found');
  if (requireActive && supplier.status !== 'active') badRequest('supplier_inactive');
  const [[product]] = await executor.query(
    'SELECT id, code, name, status, category, brand, model, unit, gross_margin FROM products WHERE id = ? LIMIT 1',
    [productId]
  );
  if (!product) badRequest('product_not_found');
  if (requireActive && product.status !== 'active') badRequest('product_inactive');
  return { supplier, product };
}

function notifyChannelsForApp(app) {
  const cfg = (app && app.config && app.config.erp && app.config.erp.notify) || {};
  const channels = ['internal', 'email'];
  if (cfg.wecom) channels.push('wecom');
  if (cfg.feishu) channels.push('feishu');
  return channels;
}

async function dispatchNotification(app, db, payload) {
  const config = (app && app.config) || { erp: { notify: {} } };
  const shim = app && app.db
    ? app
    : { db, config, logger: (app && app.logger) || null };
  try {
    return await notificationService.dispatch(shim, {
      type: 'procurement',
      bizType: 'dealer_quote',
      pushExternal: true,
      ...payload,
    });
  } catch (error) {
    if (shim.logger && shim.logger.warn) shim.logger.warn('procurement notify failed: %s', error.message);
    return { sent: 0, error: error.message };
  }
}

async function logChange(conn, entry) {
  const {
    entityType = 'dealer_quote',
    entityId = null,
    quoteId = null,
    supplierId = null,
    action,
    before = null,
    after = null,
    actor = {},
    requestId = null,
    idempotencyKey = null,
    channels = [],
  } = entry;
  const diff = logic.diffSnapshots(before, after);
  await conn.query(
    `INSERT INTO procurement_change_logs
     (entity_type, entity_id, quote_id, supplier_id, action, before_snapshot, after_snapshot, diff_snapshot,
      operator_id, operator_name, operator_role, request_id, idempotency_key, notify_channels)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      entityType,
      entityId,
      quoteId,
      supplierId,
      action,
      before === null ? null : JSON.stringify(before),
      after === null ? null : JSON.stringify(after),
      JSON.stringify(diff),
      actor.id || null,
      actor.name || null,
      actor.role || null,
      requestId || null,
      idempotencyKey || null,
      JSON.stringify(channels || []),
    ]
  );
  await audit.record(conn, {
    module: 'procurement',
    entity: entityType,
    entityId: entityId || quoteId,
    action,
    actor,
    before,
    after,
  });
}

/**
 * 事务幂等：在业务事务内先抢占幂等键，成功提交后保存响应快照；
 * 重复请求（相同 key + 相同请求摘要）直接重放响应，不同摘要则冲突。
 */
async function runIdempotent(db, { key, action, payload, actorId }, work) {
  return withTransaction(db, async (conn) => {
    const cleanKey = normalizeIdempotencyKey(key);
    let claimed = false;
    if (cleanKey) {
      const requestHash = hashRequest(action, payload, actorId);
      const [claim] = await conn.query(
        `INSERT IGNORE INTO procurement_idempotency (idempotency_key, action, request_hash, response_json)
         VALUES (?,?,?,NULL)`,
        [cleanKey, action, requestHash]
      );
      if (!claim.affectedRows) {
        const [rows] = await conn.query(
          'SELECT * FROM procurement_idempotency WHERE idempotency_key = ? FOR UPDATE',
          [cleanKey]
        );
        const row = rows[0];
        if (!row || row.action !== action || row.request_hash !== requestHash) {
          conflict('idempotency_key_conflict');
        }
        if (!row.response_json) conflict('idempotency_in_progress');
        return { value: parseJson(row.response_json, {}), replayed: true };
      }
      claimed = true;
    }
    const value = await work(conn);
    if (claimed) {
      await conn.query(
        'UPDATE procurement_idempotency SET response_json = ? WHERE idempotency_key = ?',
        [JSON.stringify(value), cleanKey]
      );
    }
    return { value, replayed: false };
  });
}

async function loadQuoteRow(executor, id, today = logic.todayString()) {
  const [rows] = await executor.query(`${QUOTE_SELECT} WHERE q.id = ? LIMIT 1`, [id]);
  return mapQuoteRow(rows[0], today);
}

async function getQuoteDetail(executor, id, { today = logic.todayString(), includeLogs = true, user = null } = {}) {
  const quote = await loadQuoteRow(executor, id, today);
  if (!quote) return null;
  const [approvalRows] = await executor.query(
    `SELECT a.*, q.status AS quote_status, q.version AS quote_version
     FROM quote_approvals a
     JOIN dealer_quotes q ON q.id = a.quote_id
     WHERE a.quote_id = ?
     ORDER BY a.round DESC, a.id ASC`,
    [id]
  );
  const approvals = approvalRows.map((row) => {
    const mapped = mapApprovalRow(row);
    mapped.can_act = user ? canActOnApproval(user, mapped) : false;
    return mapped;
  });
  const result = { ...quote, approvals };
  if (includeLogs) {
    const [logs] = await executor.query(
      'SELECT * FROM procurement_change_logs WHERE quote_id = ? ORDER BY id DESC LIMIT 100',
      [id]
    );
    result.change_logs = logs.map(mapChangeLogRow);
  }
  return result;
}

function mapChangeLogRow(row) {
  if (!row) return null;
  return {
    ...row,
    id: Number(row.id),
    entity_id: toNumber(row.entity_id),
    quote_id: toNumber(row.quote_id),
    supplier_id: toNumber(row.supplier_id),
    operator_id: toNumber(row.operator_id),
    before_snapshot: parseJson(row.before_snapshot, null),
    after_snapshot: parseJson(row.after_snapshot, null),
    diff_snapshot: parseJson(row.diff_snapshot, null),
    notify_channels: parseJson(row.notify_channels, []),
  };
}

function buildQuoteFilters(query = {}, today = logic.todayString(), { skipValidity = false } = {}) {
  const where = [];
  const params = [];
  const keyword = String(query.keyword || '').trim();
  if (keyword) {
    const like = `%${keyword}%`;
    where.push(`(q.quote_no LIKE ? OR q.title LIKE ? OR s.code LIKE ? OR s.name LIKE ?
      OR p.code LIKE ? OR p.name LIKE ? OR p.brand LIKE ? OR p.model LIKE ?)`);
    params.push(like, like, like, like, like, like, like, like);
  }
  const addEqual = (value, sql, transform = (v) => v) => {
    if (value === undefined || value === null || value === '') return;
    where.push(sql);
    params.push(transform(value));
  };
  addEqual(query.supplier_id, 'q.supplier_id = ?', (v) => Number(v));
  addEqual(query.product_id, 'q.product_id = ?', (v) => Number(v));
  addEqual(query.category, 'p.category = ?');
  addEqual(query.brand, 'p.brand = ?');
  addEqual(query.model, 'p.model = ?');
  addEqual(query.status, 'q.status = ?');
  addEqual(query.currency, 'q.currency = ?', (v) => String(v).toUpperCase());
  addEqual(query.created_by, 'q.created_by = ?', (v) => Number(v));
  if (query.created_from) {
    where.push('q.created_at >= ?');
    params.push(String(query.created_from));
  }
  if (query.created_to) {
    where.push('q.created_at <= ?');
    params.push(`${String(query.created_to)} 23:59:59`);
  }
  if (query.effective_date) {
    const date = parseDateField(query.effective_date, 'effective_date');
    where.push('(q.valid_from IS NULL OR q.valid_from <= ?) AND (q.valid_until IS NULL OR q.valid_until >= ?)');
    params.push(date, date);
  }
  const addRange = (value, sql, field) => {
    if (value === undefined || value === null || value === '') return;
    const num = Number(value);
    if (!Number.isFinite(num)) badRequest(`invalid_${field}`);
    where.push(sql);
    params.push(num);
  };
  addRange(query.min_price, 'q.quoted_price >= ?', 'min_price');
  addRange(query.max_price, 'q.quoted_price <= ?', 'max_price');
  addRange(query.min_margin, 'q.gross_margin_rate >= ?', 'min_margin');
  addRange(query.max_margin, 'q.gross_margin_rate <= ?', 'max_margin');
  const includeInvalid = String(query.include_invalid || '') === '1';
  if (!includeInvalid && !skipValidity) {
    const validity = logic.validitySql({ today });
    where.push(validity.sql);
    params.push(...validity.params);
  }
  return { whereSql: where.length ? `WHERE ${where.join(' AND ')}` : '', params, includeInvalid };
}

async function summarizeQuotes(executor, whereSql, params, today) {
  const [[agg]] = await executor.query(
    `SELECT COUNT(*) AS total,
      MIN(q.quoted_price) AS min_quoted_price, AVG(q.quoted_price) AS avg_quoted_price, MAX(q.quoted_price) AS max_quoted_price,
      MIN(q.sale_price) AS min_sale_price, AVG(q.sale_price) AS avg_sale_price
     FROM dealer_quotes q
     LEFT JOIN suppliers s ON s.id = q.supplier_id
     LEFT JOIN products p ON p.id = q.product_id
     ${whereSql}`,
    params
  );
  const [byStatusRows] = await executor.query(
    `SELECT q.status AS name, COUNT(*) AS count, MIN(q.quoted_price) AS min_price, AVG(q.quoted_price) AS avg_price
     FROM dealer_quotes q
     LEFT JOIN suppliers s ON s.id = q.supplier_id
     LEFT JOIN products p ON p.id = q.product_id
     ${whereSql} GROUP BY q.status ORDER BY count DESC`,
    params
  );
  const [bySupplierRows] = await executor.query(
    `SELECT q.supplier_id AS id, s.code AS code, s.name AS name, COUNT(*) AS count,
      MIN(q.quoted_price) AS min_price, AVG(q.quoted_price) AS avg_price
     FROM dealer_quotes q
     LEFT JOIN suppliers s ON s.id = q.supplier_id
     LEFT JOIN products p ON p.id = q.product_id
     ${whereSql} GROUP BY q.supplier_id, s.code, s.name ORDER BY count DESC`,
    params
  );
  const [byCategoryRows] = await executor.query(
    `SELECT p.category AS name, COUNT(*) AS count, MIN(q.quoted_price) AS min_price, AVG(q.quoted_price) AS avg_price
     FROM dealer_quotes q
     LEFT JOIN suppliers s ON s.id = q.supplier_id
     LEFT JOIN products p ON p.id = q.product_id
     ${whereSql} GROUP BY p.category ORDER BY count DESC`,
    params
  );
  const round = (value) => (value === null || value === undefined ? null : logic.roundMoney(value));
  const mapGroup = (row) => ({
    ...row,
    id: row.id === undefined ? undefined : toNumber(row.id),
    count: toNumber(row.count, 0),
    min_price: round(row.min_price),
    avg_price: round(row.avg_price),
  });
  return {
    total: toNumber(agg.total, 0),
    min_quoted_price: round(agg.min_quoted_price),
    avg_quoted_price: round(agg.avg_quoted_price),
    max_quoted_price: round(agg.max_quoted_price),
    min_sale_price: round(agg.min_sale_price),
    avg_sale_price: round(agg.avg_sale_price),
    by_status: byStatusRows.map(mapGroup),
    by_supplier: bySupplierRows.map(mapGroup),
    by_category: byCategoryRows.map(mapGroup),
    generated_for_date: today,
  };
}

async function listQuotes(db, query = {}, options = {}) {
  const today = options.today || logic.todayString();
  const { whereSql, params, includeInvalid } = buildQuoteFilters(query, today);
  const paginationMode = query.pagination_mode === 'cursor' || Object.prototype.hasOwnProperty.call(query, 'cursor')
    ? 'cursor'
    : 'offset';
  const pageSize = Math.min(200, Math.max(1, Number(query.page_size) || 10));
  const page = Math.max(1, Number(query.page) || 1);
  const offset = (page - 1) * pageSize;
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total
     FROM dealer_quotes q
     LEFT JOIN suppliers s ON s.id = q.supplier_id
     LEFT JOIN products p ON p.id = q.product_id
     ${whereSql}`,
    params
  );
  const summary = await summarizeQuotes(db, whereSql, params, today);
  let rows;
  let nextCursor = null;
  let hasMore = false;
  if (paginationMode === 'cursor') {
    const cursor = query.cursor ? logic.decodeCursor(query.cursor) : null;
    if (query.cursor && !cursor) badRequest('invalid_cursor');
    let cursorSql = whereSql;
    const cursorParams = [...params];
    if (cursor) {
      cursorSql += `${cursorSql ? ' AND ' : 'WHERE '} (q.created_at < ? OR (q.created_at = ? AND q.id < ?))`;
      cursorParams.push(cursor.created_at, cursor.created_at, cursor.id);
    }
    const [cursorRows] = await db.query(
      `${QUOTE_SELECT} ${cursorSql} ORDER BY q.created_at DESC, q.id DESC LIMIT ?`,
      [...cursorParams, pageSize + 1]
    );
    const mapped = cursorRows.map((row) => mapQuoteRow(row, today));
    hasMore = mapped.length > pageSize;
    const items = hasMore ? mapped.slice(0, pageSize) : mapped;
    nextCursor = hasMore && items.length ? logic.encodeCursor(items[items.length - 1]) : null;
    rows = items;
  } else {
    const order = query.sort_by && SORT_COLUMNS[query.sort_by]
      ? `ORDER BY ${SORT_COLUMNS[query.sort_by]} ${String(query.sort_order).toLowerCase() === 'asc' ? 'ASC' : 'DESC'}, q.id DESC`
      : 'ORDER BY q.created_at DESC, q.id DESC';
    const [offsetRows] = await db.query(
      `${QUOTE_SELECT} ${whereSql} ${order} LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );
    rows = offsetRows.map((row) => mapQuoteRow(row, today));
    hasMore = page * pageSize < Number(total);
    nextCursor = hasMore && rows.length ? logic.encodeCursor(rows[rows.length - 1]) : null;
  }
  return {
    items: rows,
    total: Number(total) || 0,
    page: paginationMode === 'cursor' ? null : page,
    page_size: pageSize,
    has_more: hasMore,
    next_cursor: nextCursor,
    pagination_mode: paginationMode,
    include_invalid: includeInvalid,
    summary,
  };
}

async function createQuote(db, body = {}, user = {}, options = {}) {
  const key = normalizeIdempotencyKey(options.idempotencyKey || body.idempotency_key);
  const today = options.today || logic.todayString();
  const notificationPayload = { current: null };
  const { value, replayed } = await runIdempotent(
    db,
    { key, action: 'quote.create', payload: body, actorId: user.id },
    async (conn) => {
      const input = buildQuoteInput(body, null, { isCreate: true });
      const { product } = await ensureSupplierAndProduct(conn, input.supplier_id, input.product_id, { requireActive: true });
      const pricing = logic.applySalePrice(input.quoted_price, {
        productGrossMargin: product.gross_margin,
        quoteMarginRate: input.gross_margin_rate,
      });
      const quoteNo = await nextCode(conn, 'dealer_quote', 'DQ', { period: 'ALL', width: 5 });
      const [inserted] = await conn.query(
        `INSERT INTO dealer_quotes
         (quote_no, title, supplier_id, product_id, currency, quoted_price, sale_price, gross_margin_rate, margin_source,
          moq, lead_time_days, warranty_months, payment_terms, delivery_place, valid_from, valid_until, remark,
          status, version, idempotency_key, created_by, created_by_name)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?)`,
        [
          quoteNo, input.title, input.supplier_id, input.product_id, input.currency, input.quoted_price,
          pricing.sale_price, pricing.gross_margin_rate, pricing.margin_source,
          input.moq, input.lead_time_days, input.warranty_months, input.payment_terms, input.delivery_place,
          input.valid_from, input.valid_until, input.remark, 'draft', key,
          user.id || null, user.name || null,
        ]
      );
      const id = inserted.insertId;
      const detail = await getQuoteDetail(conn, id, { today, includeLogs: false });
      await logChange(conn, {
        entityType: 'dealer_quote',
        entityId: id,
        quoteId: id,
        supplierId: input.supplier_id,
        action: 'create',
        before: null,
        after: quoteSnapshot(detail),
        actor: user,
        requestId: options.requestId,
        idempotencyKey: key,
        channels: [],
      });
      return getQuoteDetail(conn, id, { today });
    }
  );
  return value;
}

async function updateQuote(db, id, body = {}, user = {}, options = {}) {
  const quoteId = Number(id);
  if (!Number.isInteger(quoteId) || quoteId < 1) badRequest('invalid_quote_id');
  const key = normalizeIdempotencyKey(options.idempotencyKey || body.idempotency_key);
  const today = options.today || logic.todayString();
  const { value, replayed } = await runIdempotent(
    db,
    { key, action: `quote.update:${quoteId}`, payload: body, actorId: user.id },
    async (conn) => {
      const before = await loadQuoteRow(conn, quoteId, today);
      if (!before) notFound('quote_not_found');
      const version = parseVersion(body.version);
      if (before.status !== 'draft' && before.status !== 'rejected') conflict('quote_not_editable');
      const input = buildQuoteInput(body, before, { isCreate: false });
      const changedRefs = input.supplier_id !== before.supplier_id || input.product_id !== before.product_id;
      const { product } = await ensureSupplierAndProduct(conn, input.supplier_id, input.product_id, { requireActive: changedRefs });
      const pricing = logic.applySalePrice(input.quoted_price, {
        productGrossMargin: product.gross_margin,
        quoteMarginRate: input.gross_margin_rate,
      });
      const [result] = await conn.query(
        `UPDATE dealer_quotes SET
          title = ?, supplier_id = ?, product_id = ?, currency = ?, quoted_price = ?, sale_price = ?,
          gross_margin_rate = ?, margin_source = ?, moq = ?, lead_time_days = ?, warranty_months = ?,
          payment_terms = ?, delivery_place = ?, valid_from = ?, valid_until = ?, remark = ?,
          version = version + 1
         WHERE id = ? AND version = ?`,
        [
          input.title, input.supplier_id, input.product_id, input.currency, input.quoted_price,
          pricing.sale_price, pricing.gross_margin_rate, pricing.margin_source, input.moq,
          input.lead_time_days, input.warranty_months, input.payment_terms, input.delivery_place,
          input.valid_from, input.valid_until, input.remark, quoteId, version,
        ]
      );
      if (!result.affectedRows) conflict('version_conflict');
      const detail = await getQuoteDetail(conn, quoteId, { today, includeLogs: false });
      await logChange(conn, {
        entityType: 'dealer_quote',
        entityId: quoteId,
        quoteId,
        supplierId: input.supplier_id,
        action: 'update',
        before: quoteSnapshot(before),
        after: quoteSnapshot(detail),
        actor: user,
        requestId: options.requestId,
        idempotencyKey: key,
        channels: [],
      });
      return getQuoteDetail(conn, quoteId, { today });
    }
  );
  return value;
}

async function deleteQuote(db, id, body = {}, user = {}, options = {}) {
  const quoteId = Number(id);
  if (!Number.isInteger(quoteId) || quoteId < 1) badRequest('invalid_quote_id');
  const key = normalizeIdempotencyKey(options.idempotencyKey || body.idempotency_key);
  const today = options.today || logic.todayString();
  const { value, replayed } = await runIdempotent(
    db,
    { key, action: `quote.delete:${quoteId}`, payload: { version: body.version }, actorId: user.id },
    async (conn) => {
      const before = await loadQuoteRow(conn, quoteId, today);
      if (!before) notFound('quote_not_found');
      const version = parseVersion(body.version);
      if (before.status !== 'draft' && before.status !== 'rejected') conflict('quote_not_deletable');
      const [result] = await conn.query('DELETE FROM dealer_quotes WHERE id = ? AND version = ?', [quoteId, version]);
      if (!result.affectedRows) conflict('version_conflict');
      await logChange(conn, {
        entityType: 'dealer_quote',
        entityId: quoteId,
        quoteId,
        supplierId: before.supplier_id,
        action: 'delete',
        before: quoteSnapshot(before),
        after: null,
        actor: user,
        requestId: options.requestId,
        idempotencyKey: key,
        channels: [],
      });
      return { id: quoteId, deleted: true };
    }
  );
  return value;
}

async function submitQuote(db, id, body = {}, user = {}, options = {}) {
  const quoteId = Number(id);
  if (!Number.isInteger(quoteId) || quoteId < 1) badRequest('invalid_quote_id');
  const key = normalizeIdempotencyKey(options.idempotencyKey || body.idempotency_key);
  const today = options.today || logic.todayString();
  const channels = notifyChannelsForApp(options.app);
  let notifyPayload = null;
  const { value, replayed } = await runIdempotent(
    db,
    { key, action: `quote.submit:${quoteId}`, payload: { version: body.version, comment: body.comment || '' }, actorId: user.id },
    async (conn) => {
      const before = await loadQuoteRow(conn, quoteId, today);
      if (!before) notFound('quote_not_found');
      const version = parseVersion(body.version);
      if (!['draft', 'rejected'].includes(before.status)) conflict('quote_not_submittable');
      const [[roundRow]] = await conn.query(
        'SELECT COALESCE(MAX(round), 0) + 1 AS next_round FROM quote_approvals WHERE quote_id = ?',
        [quoteId]
      );
      const round = Number(roundRow.next_round);
      await conn.query(
        `UPDATE quote_approvals SET status = 'skipped', version = version + 1
         WHERE quote_id = ? AND status IN ('waiting','pending')`,
        [quoteId]
      );
      const [updated] = await conn.query(
        `UPDATE dealer_quotes SET status = 'pending', submitted_at = NOW(), version = version + 1
         WHERE id = ? AND version = ?`,
        [quoteId, version]
      );
      if (!updated.affectedRows) conflict('version_conflict');
      for (const step of logic.APPROVAL_STEPS) {
        await conn.query(
          `INSERT INTO quote_approvals
           (quote_id, supplier_id, round, step_no, step_name, approver_role, status, version, created_by, created_by_name)
           VALUES (?,?,?,?,?,?,?,1,?,?)`,
          [
            quoteId, before.supplier_id, round, step.step_no, step.step_name, step.approver_role,
            step.step_no === 1 ? 'pending' : 'waiting', user.id || null, user.name || null,
          ]
        );
      }
      const detail = await getQuoteDetail(conn, quoteId, { today, includeLogs: false });
      await logChange(conn, {
        entityType: 'dealer_quote',
        entityId: quoteId,
        quoteId,
        supplierId: before.supplier_id,
        action: 'submit',
        before: quoteSnapshot(before),
        after: quoteSnapshot(detail),
        actor: user,
        requestId: options.requestId,
        idempotencyKey: key,
        channels,
      });
      notifyPayload = {
        roles: ['procurement_specialist', 'admin'],
        title: `报价单待审批：${before.quote_no}`,
        content: `${user.name || '系统'} 提交了 ${before.supplier_name || ''} / ${before.product_name || ''} 的报价单 ${before.quote_no}，报价 ${before.quoted_price} ${before.currency}，请及时处理。`,
        bizId: quoteId,
      };
      return getQuoteDetail(conn, quoteId, { today });
    }
  );
  if (!replayed && notifyPayload) await dispatchNotification(options.app, db, notifyPayload);
  return value;
}

function canActOnApproval(user, approval) {
  if (!user || !approval) return false;
  if (approval.status !== 'pending') return false;
  if (approval.quote_status && approval.quote_status !== 'pending') return false;
  if (user.role === 'admin') return true;
  if (!ALLOWED_ROLES.includes(user.role)) return false;
  if (approval.approver_role !== user.role) return false;
  if (approval.assignee_id && Number(approval.assignee_id) !== Number(user.id)) return false;
  return true;
}

async function findActiveApproval(conn, quoteId, approvalId, today) {
  const executor = conn;
  if (approvalId !== undefined && approvalId !== null && approvalId !== '') {
    const approvalKey = parseIntStrict(approvalId, 'approval_id', { min: 1 });
    const [rows] = await executor.query(
      `SELECT a.*, q.status AS quote_status, q.version AS quote_version
       FROM quote_approvals a JOIN dealer_quotes q ON q.id = a.quote_id
       WHERE a.id = ? AND a.quote_id = ? LIMIT 1`,
      [approvalKey, quoteId]
    );
    return rows[0] ? mapApprovalRow(rows[0]) : null;
  }
  const [rows] = await executor.query(
    `SELECT a.*, q.status AS quote_status, q.version AS quote_version
     FROM quote_approvals a JOIN dealer_quotes q ON q.id = a.quote_id
     WHERE a.quote_id = ? AND a.status = 'pending'
     ORDER BY a.round DESC, a.step_no ASC, a.id ASC LIMIT 1`,
    [quoteId]
  );
  return rows[0] ? mapApprovalRow(rows[0]) : null;
}

async function approveQuote(db, id, body = {}, user = {}, options = {}) {
  const quoteId = Number(id);
  if (!Number.isInteger(quoteId) || quoteId < 1) badRequest('invalid_quote_id');
  const key = normalizeIdempotencyKey(options.idempotencyKey || body.idempotency_key);
  const today = options.today || logic.todayString();
  const channels = notifyChannelsForApp(options.app);
  let notifyPayload = null;
  const { value, replayed } = await runIdempotent(
    db,
    { key, action: `quote.approve:${quoteId}`, payload: { version: body.version, approval_id: body.approval_id || null, comment: body.comment || '' }, actorId: user.id },
    async (conn) => {
      const before = await loadQuoteRow(conn, quoteId, today);
      if (!before) notFound('quote_not_found');
      const version = parseVersion(body.version);
      if (before.status !== 'pending') conflict('quote_not_pending');
      if (Number(before.version) !== version) conflict('version_conflict');
      const approval = await findActiveApproval(conn, quoteId, body.approval_id, today);
      if (!approval) conflict('no_pending_approval');
      if (!canActOnApproval(user, approval)) forbidden('approval_forbidden');
      const comment = parseOptionalText(body.comment, 'comment', 500);
      const [updatedApproval] = await conn.query(
        `UPDATE quote_approvals
         SET status = 'approved', comment = ?, acted_by = ?, acted_by_name = ?, acted_at = NOW(), version = version + 1
         WHERE id = ? AND version = ?`,
        [comment, user.id || null, user.name || null, approval.id, approval.version]
      );
      if (!updatedApproval.affectedRows) conflict('version_conflict');
      const [nextRows] = await conn.query(
        `SELECT * FROM quote_approvals
         WHERE quote_id = ? AND round = ? AND status = 'waiting' AND step_no > ?
         ORDER BY step_no ASC LIMIT 1`,
        [quoteId, approval.round, approval.step_no]
      );
      let nextApproval = null;
      let quoteStatus = 'pending';
      if (nextRows.length) {
        nextApproval = mapApprovalRow(nextRows[0]);
        await conn.query(
          `UPDATE quote_approvals SET status = 'pending', version = version + 1 WHERE id = ? AND version = ?`,
          [nextApproval.id, nextApproval.version]
        );
      } else {
        quoteStatus = 'approved';
      }
      const [updatedQuote] = await conn.query(
        quoteStatus === 'approved'
          ? 'UPDATE dealer_quotes SET status = ?, approved_at = NOW(), version = version + 1 WHERE id = ? AND version = ?'
          : 'UPDATE dealer_quotes SET status = ?, version = version + 1 WHERE id = ? AND version = ?',
        [quoteStatus, quoteId, version]
      );
      if (!updatedQuote.affectedRows) conflict('version_conflict');
      if (quoteStatus === 'approved') {
        // 报价终审通过后，采购模块输出成本价并触发销售定价自动重算
        await procurementCost.applyProcurementCost(
          conn, before.product_id, Number(before.quoted_price), user,
          { action: 'dealer_quote_approve', reference: before.quote_no }
        );
      }
      const detail = await getQuoteDetail(conn, quoteId, { today, includeLogs: false });
      await logChange(conn, {
        entityType: 'dealer_quote',
        entityId: quoteId,
        quoteId,
        supplierId: before.supplier_id,
        action: 'approve',
        before: quoteSnapshot(before),
        after: quoteSnapshot(detail),
        actor: user,
        requestId: options.requestId,
        idempotencyKey: key,
        channels,
      });
      if (nextApproval) {
        notifyPayload = {
          roles: [nextApproval.approver_role],
          title: `报价单待审批：${before.quote_no}`,
          content: `${user.name || '系统'} 已通过上一级审批，报价单 ${before.quote_no} 进入「${nextApproval.step_name}」。`,
          bizId: quoteId,
        };
      } else {
        notifyPayload = {
          userIds: before.created_by ? [before.created_by] : [],
          title: `报价单已通过：${before.quote_no}`,
          content: `报价单 ${before.quote_no} 已完成全部审批，最终建议售价 ${detail.sale_price} ${detail.currency}。`,
          bizId: quoteId,
        };
      }
      return getQuoteDetail(conn, quoteId, { today });
    }
  );
  if (!replayed && notifyPayload) await dispatchNotification(options.app, db, notifyPayload);
  return value;
}

async function rejectQuote(db, id, body = {}, user = {}, options = {}) {
  const quoteId = Number(id);
  if (!Number.isInteger(quoteId) || quoteId < 1) badRequest('invalid_quote_id');
  const key = normalizeIdempotencyKey(options.idempotencyKey || body.idempotency_key);
  const today = options.today || logic.todayString();
  const channels = notifyChannelsForApp(options.app);
  let notifyPayload = null;
  const { value, replayed } = await runIdempotent(
    db,
    { key, action: `quote.reject:${quoteId}`, payload: { version: body.version, approval_id: body.approval_id || null, comment: body.comment || '' }, actorId: user.id },
    async (conn) => {
      const before = await loadQuoteRow(conn, quoteId, today);
      if (!before) notFound('quote_not_found');
      const version = parseVersion(body.version);
      if (before.status !== 'pending') conflict('quote_not_pending');
      if (Number(before.version) !== version) conflict('version_conflict');
      const approval = await findActiveApproval(conn, quoteId, body.approval_id, today);
      if (!approval) conflict('no_pending_approval');
      if (!canActOnApproval(user, approval)) forbidden('approval_forbidden');
      const comment = parseOptionalText(body.comment, 'comment', 500) || '驳回';
      const [updatedApproval] = await conn.query(
        `UPDATE quote_approvals
         SET status = 'rejected', comment = ?, acted_by = ?, acted_by_name = ?, acted_at = NOW(), version = version + 1
         WHERE id = ? AND version = ?`,
        [comment, user.id || null, user.name || null, approval.id, approval.version]
      );
      if (!updatedApproval.affectedRows) conflict('version_conflict');
      await conn.query(
        `UPDATE quote_approvals SET status = 'skipped', version = version + 1
         WHERE quote_id = ? AND round = ? AND status IN ('waiting','pending')`,
        [quoteId, approval.round]
      );
      const [updatedQuote] = await conn.query(
        `UPDATE dealer_quotes SET status = 'rejected', rejected_at = NOW(), version = version + 1
         WHERE id = ? AND version = ?`,
        [quoteId, version]
      );
      if (!updatedQuote.affectedRows) conflict('version_conflict');
      const detail = await getQuoteDetail(conn, quoteId, { today, includeLogs: false });
      await logChange(conn, {
        entityType: 'dealer_quote',
        entityId: quoteId,
        quoteId,
        supplierId: before.supplier_id,
        action: 'reject',
        before: quoteSnapshot(before),
        after: quoteSnapshot(detail),
        actor: user,
        requestId: options.requestId,
        idempotencyKey: key,
        channels,
      });
      notifyPayload = {
        userIds: before.created_by ? [before.created_by] : [],
        title: `报价单被驳回：${before.quote_no}`,
        content: `报价单 ${before.quote_no} 在「${approval.step_name}」被 ${user.name || '审批人'} 驳回：${comment}`,
        bizId: quoteId,
      };
      return getQuoteDetail(conn, quoteId, { today });
    }
  );
  if (!replayed && notifyPayload) await dispatchNotification(options.app, db, notifyPayload);
  return value;
}

async function withdrawQuote(db, id, body = {}, user = {}, options = {}) {
  const quoteId = Number(id);
  if (!Number.isInteger(quoteId) || quoteId < 1) badRequest('invalid_quote_id');
  const key = normalizeIdempotencyKey(options.idempotencyKey || body.idempotency_key);
  const today = options.today || logic.todayString();
  const channels = notifyChannelsForApp(options.app);
  let notifyPayload = null;
  const { value, replayed } = await runIdempotent(
    db,
    { key, action: `quote.withdraw:${quoteId}`, payload: { version: body.version, comment: body.comment || '' }, actorId: user.id },
    async (conn) => {
      const before = await loadQuoteRow(conn, quoteId, today);
      if (!before) notFound('quote_not_found');
      const version = parseVersion(body.version);
      if (before.status !== 'pending') conflict('quote_not_withdrawable');
      if (user.role !== 'admin' && Number(before.created_by) !== Number(user.id)) forbidden('withdraw_forbidden');
      if (Number(before.version) !== version) conflict('version_conflict');
      const comment = parseOptionalText(body.comment, 'comment', 500) || '撤回';
      await conn.query(
        `UPDATE quote_approvals SET status = 'withdrawn', comment = ?, acted_by = ?, acted_by_name = ?, acted_at = NOW(), version = version + 1
         WHERE quote_id = ? AND status IN ('waiting','pending')`,
        [comment, user.id || null, user.name || null, quoteId]
      );
      const [updatedQuote] = await conn.query(
        `UPDATE dealer_quotes SET status = 'withdrawn', withdrawn_at = NOW(), version = version + 1
         WHERE id = ? AND version = ?`,
        [quoteId, version]
      );
      if (!updatedQuote.affectedRows) conflict('version_conflict');
      const detail = await getQuoteDetail(conn, quoteId, { today, includeLogs: false });
      await logChange(conn, {
        entityType: 'dealer_quote',
        entityId: quoteId,
        quoteId,
        supplierId: before.supplier_id,
        action: 'withdraw',
        before: quoteSnapshot(before),
        after: quoteSnapshot(detail),
        actor: user,
        requestId: options.requestId,
        idempotencyKey: key,
        channels,
      });
      notifyPayload = {
        roles: ['procurement_specialist', 'admin'],
        title: `报价单已撤回：${before.quote_no}`,
        content: `${user.name || '系统'} 撤回了报价单 ${before.quote_no}，原因：${comment}`,
        bizId: quoteId,
      };
      return getQuoteDetail(conn, quoteId, { today });
    }
  );
  if (!replayed && notifyPayload) await dispatchNotification(options.app, db, notifyPayload);
  return value;
}

async function transferApproval(db, id, body = {}, user = {}, options = {}) {
  const quoteId = Number(id);
  if (!Number.isInteger(quoteId) || quoteId < 1) badRequest('invalid_quote_id');
  const key = normalizeIdempotencyKey(options.idempotencyKey || body.idempotency_key);
  const today = options.today || logic.todayString();
  const channels = notifyChannelsForApp(options.app);
  let notifyPayload = null;
  const { value, replayed } = await runIdempotent(
    db,
    { key, action: `quote.transfer:${quoteId}`, payload: { version: body.version, approval_id: body.approval_id || null, to_user_id: body.to_user_id || null, comment: body.comment || '' }, actorId: user.id },
    async (conn) => {
      const before = await loadQuoteRow(conn, quoteId, today);
      if (!before) notFound('quote_not_found');
      const version = parseVersion(body.version);
      if (before.status !== 'pending') conflict('quote_not_pending');
      if (Number(before.version) !== version) conflict('version_conflict');
      const approval = await findActiveApproval(conn, quoteId, body.approval_id, today);
      if (!approval) conflict('no_pending_approval');
      if (!canActOnApproval(user, approval)) forbidden('approval_forbidden');
      const toUserId = parseIntStrict(body.to_user_id, 'to_user_id', { required: true, min: 1 });
      const [[target]] = await conn.query(
        'SELECT id, username, name, role, status FROM users WHERE id = ? LIMIT 1',
        [toUserId]
      );
      if (!target || target.status !== 'active') badRequest('invalid_transfer_target');
      if (!ALLOWED_ROLES.includes(target.role)) badRequest('invalid_transfer_target');
      if (target.role !== approval.approver_role) badRequest('transfer_role_mismatch');
      if (Number(target.id) === Number(user.id)) badRequest('transfer_to_self');
      const comment = parseOptionalText(body.comment, 'comment', 500);
      const [updatedApproval] = await conn.query(
        `UPDATE quote_approvals
         SET status = 'transferred', comment = ?, acted_by = ?, acted_by_name = ?, acted_at = NOW(), version = version + 1
         WHERE id = ? AND version = ?`,
        [comment || `转办给 ${target.name}`, user.id || null, user.name || null, approval.id, approval.version]
      );
      if (!updatedApproval.affectedRows) conflict('version_conflict');
      const [inserted] = await conn.query(
        `INSERT INTO quote_approvals
         (quote_id, supplier_id, round, step_no, step_name, approver_role, assignee_id, assignee_name, status, comment,
          version, created_by, created_by_name)
         VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?)`,
        [
          quoteId, before.supplier_id, approval.round, approval.step_no, approval.step_name, target.role,
          target.id, target.name, 'pending', comment || `${user.name || '审批人'} 转办`,
          user.id || null, user.name || null,
        ]
      );
      const [updatedQuote] = await conn.query(
        'UPDATE dealer_quotes SET version = version + 1 WHERE id = ? AND version = ?',
        [quoteId, version]
      );
      if (!updatedQuote.affectedRows) conflict('version_conflict');
      const detail = await getQuoteDetail(conn, quoteId, { today, includeLogs: false });
      await logChange(conn, {
        entityType: 'quote_approval',
        entityId: inserted.insertId,
        quoteId,
        supplierId: before.supplier_id,
        action: 'transfer',
        before: approvalSnapshot(approval),
        after: approvalSnapshot({
          ...approval,
          id: inserted.insertId,
          assignee_id: target.id,
          assignee_name: target.name,
          status: 'pending',
          version: 1,
        }),
        actor: user,
        requestId: options.requestId,
        idempotencyKey: key,
        channels,
      });
      notifyPayload = {
        userIds: [target.id],
        title: `报价单审批已转办给您：${before.quote_no}`,
        content: `${user.name || '审批人'} 将报价单 ${before.quote_no} 的「${approval.step_name}」转办给您，请及时处理。`,
        bizId: quoteId,
      };
      return getQuoteDetail(conn, quoteId, { today });
    }
  );
  if (!replayed && notifyPayload) await dispatchNotification(options.app, db, notifyPayload);
  return value;
}

async function listApprovals(db, query = {}, user = {}) {
  const where = [];
  const params = [];
  if (query.status) {
    where.push('a.status = ?');
    params.push(String(query.status));
  }
  if (query.quote_id) {
    where.push('a.quote_id = ?');
    params.push(Number(query.quote_id));
  }
  if (query.approver_role) {
    where.push('a.approver_role = ?');
    params.push(String(query.approver_role));
  }
  if (query.assignee_id) {
    where.push('a.assignee_id = ?');
    params.push(Number(query.assignee_id));
  }
  if (String(query.mine || '') === '1' && user && user.id) {
    where.push("(a.assignee_id = ? OR (a.assignee_id IS NULL AND a.approver_role = ?))");
    params.push(Number(user.id), user.role);
  }
  const keyword = String(query.keyword || '').trim();
  if (keyword) {
    const like = `%${keyword}%`;
    where.push('(q.quote_no LIKE ? OR q.title LIKE ? OR s.name LIKE ? OR p.name LIKE ?)');
    params.push(like, like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const page = Math.max(1, Number(query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(query.page_size) || 10));
  const offset = (page - 1) * pageSize;
  const fromSql = `FROM quote_approvals a
    JOIN dealer_quotes q ON q.id = a.quote_id
    LEFT JOIN suppliers s ON s.id = q.supplier_id
    LEFT JOIN products p ON p.id = q.product_id
    ${whereSql}`;
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total ${fromSql}`, params);
  const [rows] = await db.query(
    `SELECT a.*, q.quote_no, q.title, q.status AS quote_status, q.version AS quote_version,
      q.quoted_price, q.sale_price, q.gross_margin_rate, q.currency, q.created_by AS quote_created_by,
      q.created_by_name, s.code AS supplier_code, s.name AS supplier_name,
      p.code AS product_code, p.name AS product_name, p.unit AS product_unit
     ${fromSql}
     ORDER BY a.created_at DESC, a.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  const items = rows.map((row) => {
    const mapped = mapApprovalRow(row);
    mapped.can_act = canActOnApproval(user, mapped);
    mapped.quote_created_by = toNumber(row.quote_created_by);
    mapped.supplier_name = row.supplier_name;
    mapped.supplier_code = row.supplier_code;
    mapped.product_name = row.product_name;
    mapped.product_code = row.product_code;
    mapped.product_unit = row.product_unit;
    mapped.currency = row.currency;
    mapped.quote_no = row.quote_no;
    mapped.title = row.title;
    return mapped;
  });
  return { items, total: Number(total) || 0, page, page_size: pageSize };
}

async function listChangeLogs(db, query = {}) {
  const where = [];
  const params = [];
  if (query.entity_type) { where.push('l.entity_type = ?'); params.push(String(query.entity_type)); }
  if (query.entity_id) { where.push('l.entity_id = ?'); params.push(Number(query.entity_id)); }
  if (query.quote_id) { where.push('l.quote_id = ?'); params.push(Number(query.quote_id)); }
  if (query.action) { where.push('l.action = ?'); params.push(String(query.action)); }
  if (query.operator_id) { where.push('l.operator_id = ?'); params.push(Number(query.operator_id)); }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const page = Math.max(1, Number(query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(query.page_size) || 20));
  const offset = (page - 1) * pageSize;
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM procurement_change_logs l ${whereSql}`, params);
  const [rows] = await db.query(
    `SELECT l.* FROM procurement_change_logs l ${whereSql} ORDER BY l.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return {
    items: rows.map(mapChangeLogRow),
    total: Number(total) || 0,
    page,
    page_size: pageSize,
  };
}

async function listOptions(db, user = {}) {
  const [suppliers] = await db.query(
    `SELECT id, code, name, contact, phone, email, status FROM suppliers
     ORDER BY (status = 'active') DESC, id ASC`
  );
  const [products] = await db.query(
    `SELECT id, code, name, category, brand, model, unit, gross_margin, sale_price, cost_price, status, product_type
     FROM products ORDER BY (status = 'active') DESC, id ASC`
  );
  const [approvers] = await db.query(
    `SELECT id, username, name, role, email FROM users
     WHERE status = 'active' AND role IN ('admin','procurement_specialist') ORDER BY id ASC`
  );
  return {
    suppliers: suppliers.map((row) => ({ ...row, id: Number(row.id) })),
    products: products.map((row) => ({
      ...row,
      id: Number(row.id),
      gross_margin: toNumber(row.gross_margin),
      sale_price: toNumber(row.sale_price),
      cost_price: toNumber(row.cost_price),
    })),
    approvers: approvers.map((row) => ({ ...row, id: Number(row.id) })),
    statuses: logic.QUOTE_STATUSES,
    approval_statuses: logic.APPROVAL_STATUSES,
    current_user: user ? { id: user.id, name: user.name, role: user.role } : null,
  };
}

function resolveCompareScope(input = {}) {
  const rawIds = Array.isArray(input.quote_ids) ? input.quote_ids : [];
  const quoteIds = [...new Set(rawIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  const scope = input.scope || (quoteIds.length ? 'selected' : 'all');
  if (scope === 'selected' && !quoteIds.length) badRequest('quote_ids_required');
  return { scope: scope === 'selected' ? 'selected' : 'all', quoteIds };
}

async function loadCompareRows(db, input, today) {
  const { scope, quoteIds } = resolveCompareScope(input);
  if (scope === 'selected') {
    const [rows] = await db.query(`${QUOTE_SELECT} WHERE q.id IN (${quoteIds.map(() => '?').join(',')})`, quoteIds);
    const mapped = rows.map((row) => mapQuoteRow(row, today));
    const { valid, invalid } = logic.filterValidQuotes(mapped, { today });
    return { scope, quoteIds, valid, invalid };
  }
  const { whereSql, params } = buildQuoteFilters(input.filters || input.query || {}, today);
  const [rows] = await db.query(`${QUOTE_SELECT} ${whereSql} ORDER BY q.quoted_price ASC, q.id ASC`, params);
  const mapped = rows.map((row) => mapQuoteRow(row, today));
  const { valid, invalid } = logic.filterValidQuotes(mapped, { today });
  return { scope, quoteIds, valid, invalid };
}

async function compareQuotes(db, input = {}, options = {}) {
  const today = options.today || logic.todayString();
  const { scope, quoteIds, valid, invalid } = await loadCompareRows(db, input, today);
  const diff = logic.computeQuoteDiff(valid);
  return {
    scope,
    quote_ids: quoteIds,
    rows: valid,
    excluded: invalid,
    columns: logic.COMPARE_COLUMNS,
    diff_fields: diff.diff_fields,
    highlights: diff.highlights,
    summary: diff.summary,
  };
}

async function exportCompareCsv(db, input = {}, options = {}) {
  const today = options.today || logic.todayString();
  const { scope, quoteIds, valid, invalid } = await loadCompareRows(db, input, today);
  const diff = logic.computeQuoteDiff(valid);
  const rows = valid.map((row) => ({ ...row, highlight_fields: diff.highlights[String(row.id)] || [] }));
  const content = logic.buildCompareCsv(rows, logic.COMPARE_COLUMNS);
  const stamp = logic.todayString().replace(/-/g, '');
  return {
    filename: `quote-compare-${scope}-${stamp}.csv`,
    contentType: 'text/csv; charset=utf-8',
    content,
    scope,
    quote_ids: quoteIds,
    row_count: rows.length,
    excluded_count: invalid.length,
    diff_fields: diff.diff_fields,
    summary: diff.summary,
  };
}

module.exports = {
  ALLOWED_ROLES,
  mapQuoteRow,
  mapApprovalRow,
  mapChangeLogRow,
  buildQuoteInput,
  buildQuoteFilters,
  canActOnApproval,
  listQuotes,
  getQuoteDetail,
  loadQuoteRow,
  createQuote,
  updateQuote,
  deleteQuote,
  submitQuote,
  approveQuote,
  rejectQuote,
  withdrawQuote,
  transferApproval,
  listApprovals,
  listChangeLogs,
  listOptions,
  compareQuotes,
  exportCompareCsv,
  logic,
};
